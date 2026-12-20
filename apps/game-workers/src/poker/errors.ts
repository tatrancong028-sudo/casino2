export class PokerFsmError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PokerFsmError";
    this.code = code;
  }
}
