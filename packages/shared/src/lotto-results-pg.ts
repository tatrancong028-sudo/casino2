import pg from "pg";
import {
  generateFastDrawBoard,
  isFastProduct,
  normalizeStation,
  parsePrizeBoard,
  prizeStructureFor,
  type LottoProduct,
  type PrizeBoard
} from "./lotto-prizes.js";
import {
  lottoHttpError,
  requireLottoProduct,
  requirePeriodKey,
  type LottoApprovalStatus,
  type LottoResultKey,
  type LottoResultRecord,
  type LottoResultSource,
  type LottoResultStore
} from "./lotto-results.js";

type ResultRow = {
  product: LottoProduct;
  period_key: string;
  station: string;
  prizes: PrizeBoard;
  source: LottoResultSource;
  approval_status: LottoApprovalStatus;
  source_ref: string | null;
  entered_by: string | null;
  approved_by: string | null;
  created_at: Date;
  approved_at: Date | null;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function uuidOrNull(value: string | undefined): string | null {
  if (!value) return null;
  return UUID_RE.test(value) ? value : null;
}

function mapRow(row: ResultRow): LottoResultRecord {
  const record: LottoResultRecord = {
    product: row.product,
    periodKey: row.period_key,
    station: row.station,
    source: row.source,
    approvalStatus: row.approval_status,
    prizes: row.prizes,
    createdAt: row.created_at.toISOString()
  };
  if (row.source_ref) record.sourceRef = row.source_ref;
  if (row.entered_by) record.enteredBy = row.entered_by;
  if (row.approved_by) record.approvedBy = row.approved_by;
  if (row.approved_at) record.approvedAt = row.approved_at.toISOString();
  return record;
}

const SELECT_SQL = `
  SELECT product, period_key, station, prizes, source, approval_status,
         source_ref, entered_by, approved_by, created_at, approved_at
    FROM casino.lotto_results
`;

/** PostgreSQL store shared by game-workers and backoffice. */
export class PgLottoResultStore implements LottoResultStore {
  readonly #pool: pg.Pool;
  readonly #ownsPool: boolean;

  constructor(pool: pg.Pool, ownsPool = false) {
    this.#pool = pool;
    this.#ownsPool = ownsPool;
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): PgLottoResultStore {
    const connectionString = env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to persist lotto results");
    }
    return new PgLottoResultStore(new pg.Pool({ connectionString }), true);
  }

  async close(): Promise<void> {
    if (this.#ownsPool) {
      await this.#pool.end();
    }
  }

  async get(query: LottoResultKey): Promise<LottoResultRecord | undefined> {
    const product = requireLottoProduct(query.product);
    const periodKey = requirePeriodKey(query.periodKey);
    const station = normalizeStation(product, query.station);
    const result = await this.#pool.query<ResultRow>(
      `${SELECT_SQL} WHERE product = $1 AND period_key = $2 AND station = $3`,
      [product, periodKey, station]
    );
    const row = result.rows[0];
    return row ? mapRow(row) : undefined;
  }

  async list(filter?: { product?: LottoProduct; periodKey?: string }): Promise<LottoResultRecord[]> {
    const clauses: string[] = [];
    const values: string[] = [];
    if (filter?.product) {
      values.push(filter.product);
      clauses.push(`product = $${values.length}`);
    }
    if (filter?.periodKey) {
      values.push(filter.periodKey);
      clauses.push(`period_key = $${values.length}`);
    }
    const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
    const result = await this.#pool.query<ResultRow>(
      `${SELECT_SQL}${where} ORDER BY created_at ASC, station ASC`,
      values
    );
    return result.rows.map(mapRow);
  }

  async recordFastDraw(input: {
    product: "FAST_1M" | "FAST_5M";
    periodKey: string;
    now?: Date;
    nextDigit?: () => number;
  }): Promise<LottoResultRecord> {
    const product = input.product;
    const periodKey = requirePeriodKey(input.periodKey);
    const station = normalizeStation(product, "FAST");
    const existing = await this.get({ product, periodKey, station });
    if (existing) {
      return existing;
    }
    const now = input.now ?? new Date();
    const prizes = generateFastDrawBoard(input.nextDigit);
    const inserted = await this.#pool.query<ResultRow>(
      `INSERT INTO casino.lotto_results (
         product, period_key, station, structure, prizes, source,
         approval_status, created_at, approved_at
       ) VALUES ($1, $2, $3, 'NORTH_27', $4::jsonb, 'csprng', 'approved', $5, $5)
       ON CONFLICT (product, period_key, station) DO NOTHING
       RETURNING product, period_key, station, prizes, source, approval_status,
                 source_ref, entered_by, approved_by, created_at, approved_at`,
      [product, periodKey, station, JSON.stringify(prizes), now.toISOString()]
    );
    const row = inserted.rows[0];
    if (row) {
      return mapRow(row);
    }
    const raced = await this.get({ product, periodKey, station });
    if (!raced) {
      throw new Error("lotto fast draw insert raced and left no row");
    }
    return raced;
  }

  async enterRegionResult(input: {
    product: string;
    periodKey: string;
    station?: string;
    prizes: unknown;
    source: "admin_enter" | "admin_sync";
    sourceRef?: string;
    actorUserId: string;
    now?: Date;
  }): Promise<LottoResultRecord> {
    const product = requireLottoProduct(input.product);
    if (isFastProduct(product)) {
      throw lottoHttpError("fast draws are generated by CSPRNG and cannot be entered by admin", 409);
    }
    const periodKey = requirePeriodKey(input.periodKey);
    const station = normalizeStation(product, input.station);
    const prizes = parsePrizeBoard(prizeStructureFor(product), input.prizes);
    const existing = await this.get({ product, periodKey, station });
    if (existing?.approvalStatus === "approved") {
      throw lottoHttpError("approved result cannot be replaced", 409);
    }
    const now = input.now ?? new Date();
    const createdAt = existing?.createdAt ?? now.toISOString();
    const upserted = await this.#pool.query<ResultRow>(
      `INSERT INTO casino.lotto_results (
         product, period_key, station, structure, prizes, source, approval_status,
         source_ref, entered_by, created_at, approved_at, approved_by
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'pending', $7, $8, $9, NULL, NULL)
       ON CONFLICT (product, period_key, station) DO UPDATE SET
         structure = EXCLUDED.structure,
         prizes = EXCLUDED.prizes,
         source = EXCLUDED.source,
         approval_status = 'pending',
         source_ref = EXCLUDED.source_ref,
         entered_by = EXCLUDED.entered_by,
         approved_at = NULL,
         approved_by = NULL
       WHERE casino.lotto_results.approval_status = 'pending'
       RETURNING product, period_key, station, prizes, source, approval_status,
                 source_ref, entered_by, approved_by, created_at, approved_at`,
      [
        product,
        periodKey,
        station,
        prizes.structure,
        JSON.stringify(prizes),
        input.source,
        input.sourceRef ?? null,
        uuidOrNull(input.actorUserId),
        createdAt
      ]
    );
    const row = upserted.rows[0];
    if (!row) {
      throw lottoHttpError("approved result cannot be replaced", 409);
    }
    return mapRow(row);
  }

  async approveRegionResult(input: {
    product: string;
    periodKey: string;
    station?: string;
    actorUserId: string;
    now?: Date;
  }): Promise<LottoResultRecord> {
    const product = requireLottoProduct(input.product);
    if (isFastProduct(product)) {
      throw lottoHttpError("fast draws are approved by the CSPRNG draw engine", 409);
    }
    const periodKey = requirePeriodKey(input.periodKey);
    const station = normalizeStation(product, input.station);
    const existing = await this.get({ product, periodKey, station });
    if (!existing) {
      throw lottoHttpError("result not found", 404);
    }
    if (existing.approvalStatus === "approved") {
      return existing;
    }
    parsePrizeBoard(prizeStructureFor(product), existing.prizes);
    const now = input.now ?? new Date();
    const updated = await this.#pool.query<ResultRow>(
      `UPDATE casino.lotto_results
          SET approval_status = 'approved',
              approved_by = $4,
              approved_at = $5
        WHERE product = $1 AND period_key = $2 AND station = $3
          AND approval_status = 'pending'
        RETURNING product, period_key, station, prizes, source, approval_status,
                  source_ref, entered_by, approved_by, created_at, approved_at`,
      [product, periodKey, station, uuidOrNull(input.actorUserId), now.toISOString()]
    );
    const row = updated.rows[0];
    if (row) {
      return mapRow(row);
    }
    const raced = await this.get({ product, periodKey, station });
    if (!raced) {
      throw lottoHttpError("result not found", 404);
    }
    return raced;
  }

  async restore(query: LottoResultKey, snapshot: LottoResultRecord | null): Promise<void> {
    const product = requireLottoProduct(query.product);
    const periodKey = requirePeriodKey(query.periodKey);
    const station = normalizeStation(product, query.station);
    if (!snapshot) {
      await this.#pool.query(
        `DELETE FROM casino.lotto_results
          WHERE product = $1 AND period_key = $2 AND station = $3`,
        [product, periodKey, station]
      );
      return;
    }
    await this.#pool.query(
      `INSERT INTO casino.lotto_results (
         product, period_key, station, structure, prizes, source, approval_status,
         source_ref, entered_by, approved_by, created_at, approved_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (product, period_key, station) DO UPDATE SET
         structure = EXCLUDED.structure,
         prizes = EXCLUDED.prizes,
         source = EXCLUDED.source,
         approval_status = EXCLUDED.approval_status,
         source_ref = EXCLUDED.source_ref,
         entered_by = EXCLUDED.entered_by,
         approved_by = EXCLUDED.approved_by,
         created_at = EXCLUDED.created_at,
         approved_at = EXCLUDED.approved_at`,
      [
        snapshot.product,
        snapshot.periodKey,
        snapshot.station,
        snapshot.prizes.structure,
        JSON.stringify(snapshot.prizes),
        snapshot.source,
        snapshot.approvalStatus,
        snapshot.sourceRef ?? null,
        uuidOrNull(snapshot.enteredBy),
        uuidOrNull(snapshot.approvedBy),
        snapshot.createdAt,
        snapshot.approvedAt ?? null
      ]
    );
  }
}
