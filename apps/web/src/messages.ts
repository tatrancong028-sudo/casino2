import { ApiError } from "./api.js";

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Tài khoản hoặc mật khẩu không đúng",
  ACCOUNT_LOCKED: "Tài khoản tạm khóa. Thử lại sau.",
  RATE_LIMITED: "Bạn thao tác quá nhanh. Đợi rồi thử lại.",
  OTP_INVALID: "Mã OTP không đúng",
  OTP_EXPIRED: "Mã OTP đã hết hạn. Hãy gửi lại mã.",
  OTP_LOCKED: "Bước OTP tạm khóa. Thử lại sau.",
  OAUTH_PROVIDER_NOT_CONFIGURED: "Nhà cung cấp OAuth chưa được cấu hình",
  INVALID_OAUTH_TOKEN: "Token OAuth không hợp lệ",
  FINGERPRINT_REQUIRED: "Thiếu fingerprint thiết bị",
  IDENTITY_TAKEN: "Username, email hoặc số điện thoại đã được dùng",
  INVALID_USERNAME: "Username gồm 3–32 ký tự chữ thường, số hoặc gạch dưới",
  INVALID_EMAIL: "Email không đúng định dạng",
  INVALID_PHONE: "Số điện thoại không đúng định dạng",
  INVALID_PASSWORD: "Mật khẩu tối thiểu 8 ký tự",
  UNAUTHORIZED: "Phiên đăng nhập không hợp lệ",
  SESSION_REVOKED: "Phiên đăng nhập đã hết hạn",
  CLONE_LIMIT: "Thiết bị này đã tạo quá số tài khoản cho phép"
};

export function messageForError(error: unknown): string {
  if (error instanceof ApiError) {
    const mapped = MESSAGES[error.code];
    if (error.code === "OAUTH_PROVIDER_NOT_CONFIGURED") {
      const provider = /facebook/i.test(error.message) ? "Facebook" : /google/i.test(error.message) ? "Google" : "OAuth";
      return `${provider} chưa được cấu hình.`;
    }
    return mapped || error.message || error.code;
  }
  if (error instanceof Error) return error.message;
  return "Không thực hiện được yêu cầu";
}
