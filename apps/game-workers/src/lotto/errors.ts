export class LottoTicketError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "LottoTicketError";
    this.code = code;
    this.status = status;
  }
}
