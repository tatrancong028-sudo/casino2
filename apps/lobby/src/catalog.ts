import { GAME_CODES, type GameCode } from "@casino/shared/games";

export const LOBBY_GROUPS = ["bai", "mini", "slot", "lode"] as const;
export type LobbyGroup = (typeof LOBBY_GROUPS)[number];

export type StakeRow = {
  name: string;
  min: number;
  max: number;
};

export type LobbyGame = {
  id: GameCode;
  name: string;
  group: LobbyGroup;
  blurb: string;
  visual: "cards" | "dice" | "discs" | "mascots" | "slot" | "lotto";
  cards?: [string, string];
  dice?: [string, string, string];
  stakes: StakeRow[];
};

export type LobbyEvent = {
  id: string;
  title: string;
  body: string;
};

export const LOBBY_GAMES: readonly LobbyGame[] = [
  {
    id: "baccarat",
    name: "Baccarat",
    group: "bai",
    blurb: "Player, Banker, Tie",
    visual: "cards",
    cards: ["as", "kh"],
    stakes: [
      { name: "Bàn thường", min: 2000, max: 20000 },
      { name: "Bàn trung", min: 10000, max: 100000 },
      { name: "Bàn cao", min: 50000, max: 500000 }
    ]
  },
  {
    id: "poker",
    name: "Poker",
    group: "bai",
    blurb: "Texas Hold'em 6–9 ghế",
    visual: "cards",
    cards: ["ah", "kd"],
    stakes: [
      { name: "Buy-in thấp", min: 4000, max: 10000 },
      { name: "Buy-in trung", min: 20000, max: 50000 },
      { name: "Buy-in cao", min: 80000, max: 200000 }
    ]
  },
  {
    id: "tien-len",
    name: "Tiến Lên",
    group: "bai",
    blurb: "Miền Nam, 4 người",
    visual: "cards",
    cards: ["3s", "2h"],
    stakes: [
      { name: "Mức 1.000", min: 1000, max: 1000 },
      { name: "Mức 5.000", min: 5000, max: 5000 },
      { name: "Mức 20.000", min: 20000, max: 20000 }
    ]
  },
  {
    id: "ba-cay",
    name: "Ba Cây",
    group: "bai",
    blurb: "36 lá, có Chương",
    visual: "cards",
    cards: ["ad", "9c"],
    stakes: [
      { name: "Mức 1.000", min: 1000, max: 1000 },
      { name: "Mức 5.000", min: 5000, max: 5000 },
      { name: "Mức 10.000", min: 10000, max: 10000 }
    ]
  },
  {
    id: "tai-xiu",
    name: "Tài Xỉu",
    group: "mini",
    blurb: "Phiên 60 giây",
    visual: "dice",
    dice: ["2", "5", "6"],
    stakes: [
      { name: "Bàn 1.000", min: 1000, max: 20000 },
      { name: "Bàn 5.000", min: 5000, max: 100000 },
      { name: "Bàn 10.000", min: 10000, max: 200000 }
    ]
  },
  {
    id: "xoc-dia",
    name: "Xóc Đĩa",
    group: "mini",
    blurb: "6 cửa, phiên 45 giây",
    visual: "discs",
    stakes: [
      { name: "Bàn 1.000", min: 1000, max: 20000 },
      { name: "Bàn 5.000", min: 5000, max: 80000 },
      { name: "Bàn 10.000", min: 10000, max: 150000 }
    ]
  },
  {
    id: "bau-cua",
    name: "Bầu Cua",
    group: "mini",
    blurb: "6 linh vật",
    visual: "mascots",
    stakes: [
      { name: "Bàn 500", min: 500, max: 10000 },
      { name: "Bàn 2.000", min: 2000, max: 40000 },
      { name: "Bàn 5.000", min: 5000, max: 80000 }
    ]
  },
  {
    id: "slot",
    name: "Slot",
    group: "slot",
    blurb: "3x5, 25 dòng",
    visual: "slot",
    stakes: [
      { name: "100 xu / vòng", min: 100, max: 100 },
      { name: "500 xu / vòng", min: 500, max: 500 },
      { name: "1.000 xu / vòng", min: 1000, max: 1000 }
    ]
  },
  {
    id: "lo-de",
    name: "Lô Đề",
    group: "lode",
    blurb: "3 miền và quay nhanh",
    visual: "lotto",
    stakes: [
      { name: "1.000 xu / điểm", min: 1000, max: 1000 },
      { name: "5.000 xu / điểm", min: 5000, max: 5000 },
      { name: "10.000 xu / điểm", min: 10000, max: 10000 }
    ]
  }
];

export const LOBBY_EVENTS: readonly LobbyEvent[] = [
  {
    id: "checkin",
    title: "Điểm danh xu ảo",
    body: "Nhận xu ảo trong game. Xu không đổi thành tiền thật."
  },
  {
    id: "tai-xiu-week",
    title: "Tuần Tài Xỉu",
    body: "Sự kiện giải trí trên sảnh. Chỉ dùng xu ảo."
  },
  {
    id: "slot-night",
    title: "Đêm Slot",
    body: "Quay Slot bằng xu ảo. Không có nạp hay rút tiền thật."
  }
];

export const GROUP_LABELS: Record<LobbyGroup | "all" | "favorites", string> = {
  all: "Tất cả",
  favorites: "Yêu thích",
  bai: "Game Bài",
  mini: "Mini/Phiên",
  slot: "Slot",
  lode: "Lô Đề"
};

export function formatXu(value: number): string {
  return new Intl.NumberFormat("vi-VN").format(value);
}

export function stakeLabel(game: LobbyGame): string {
  const mins = game.stakes.map((row) => row.min);
  const lowest = Math.min(...mins);
  const highest = Math.max(...game.stakes.map((row) => row.max));
  if (lowest === highest) return `${formatXu(lowest)} xu`;
  return `${formatXu(lowest)} – ${formatXu(highest)} xu`;
}

export function gameById(id: string): LobbyGame | undefined {
  return LOBBY_GAMES.find((game) => game.id === id);
}

export function assertNineGames(): void {
  const ids = LOBBY_GAMES.map((game) => game.id);
  if (ids.length !== GAME_CODES.length || GAME_CODES.some((code) => !ids.includes(code))) {
    throw new Error("Lobby catalog must include all 9 games");
  }
}
