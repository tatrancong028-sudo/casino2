import { createAuthClient, ApiError } from "./api.js";
import { messageForError } from "./messages.js";
import { requestFacebookAccessToken, requestGoogleIdToken } from "./oauth.js";
import { resolveRoute, screenForPath } from "./router.js";
import {
  clearPendingOtp,
  readPendingOtp,
  readSession,
  writePendingOtp
} from "./session.js";
import { browserStore } from "./storage.js";
import { isTwoFactorChallenge } from "./types.js";

const store = browserStore();
const client = createAuthClient({ store });

const banner = document.getElementById("banner") as HTMLDivElement;
const screens = [...document.querySelectorAll<HTMLElement>(".screen")];
const otpInputs = [...document.querySelectorAll<HTMLInputElement>("#otp-boxes input")];
const resendBtn = document.getElementById("otp-resend") as HTMLButtonElement;

let otpContext: "login" | "oauth" = "login";
let resendLeft = 60;
let resendTimer: number | null = null;

function showBanner(message: string, kind: "error" | "success" = "error") {
  banner.hidden = !message;
  banner.textContent = message || "";
  banner.classList.toggle("is-success", kind === "success");
}

function clearErrors(form: HTMLFormElement) {
  form.querySelectorAll(".error").forEach((node) => {
    node.textContent = "";
  });
}

function setError(id: string, message: string) {
  const node = document.getElementById(id);
  if (node) node.textContent = message;
}

function setBusy(form: HTMLFormElement, busy: boolean) {
  const button = form.querySelector<HTMLButtonElement>("button.primary");
  if (!button) return;
  button.disabled = busy;
  if (busy) {
    button.dataset.label = button.textContent ?? "";
    button.textContent = "Đang xử lý…";
  } else if (button.dataset.label) {
    button.textContent = button.dataset.label;
  }
}

function currentNext(): string {
  const next = new URLSearchParams(location.search).get("next");
  return next && next.startsWith("/") ? next : "/sanh";
}

function navigate(path: string, replace = false) {
  if (replace) history.replaceState({}, "", path);
  else history.pushState({}, "", path);
  void render();
}

function showScreen(name: string) {
  screens.forEach((screen) => {
    screen.classList.toggle("is-active", screen.dataset.screen === name);
  });
  document.getElementById("auth-shell")?.classList.toggle("is-hidden", name === "lobby");
  document.getElementById("lobby-shell")?.classList.toggle("is-hidden", name !== "lobby");
}

function otpValue() {
  return otpInputs.map((input) => input.value).join("");
}

function startResend() {
  resendLeft = 60;
  resendBtn.disabled = true;
  resendBtn.textContent = `Gửi lại mã sau ${resendLeft}s`;
  if (resendTimer) window.clearInterval(resendTimer);
  resendTimer = window.setInterval(() => {
    resendLeft -= 1;
    if (resendLeft <= 0) {
      if (resendTimer) window.clearInterval(resendTimer);
      resendBtn.disabled = false;
      resendBtn.textContent = "Gửi lại mã";
    } else {
      resendBtn.textContent = `Gửi lại mã sau ${resendLeft}s`;
    }
  }, 1000);
}

function startOtp() {
  const pending = readPendingOtp(store);
  const title = document.getElementById("otp-title");
  const lead = document.getElementById("otp-lead");
  if (title) title.textContent = otpContext === "oauth" ? "Xác thực tài khoản OAuth" : "Xác thực đăng nhập";
  if (lead) {
    lead.textContent = pending?.destination
      ? `Mã đã gửi tới ${pending.destination}.`
      : "Nhập mã 6 số để hoàn tất đăng nhập.";
  }
  const error = document.getElementById("otp-error");
  if (error) error.textContent = "";
  otpInputs.forEach((input) => {
    input.value = "";
  });
  otpInputs[0]?.focus();
  startResend();
}

function looksLikeEmail(value: string) {
  return value.includes("@");
}

function contactPayload(contact: string): { email?: string; phone?: string } {
  return looksLikeEmail(contact) ? { email: contact } : { phone: contact };
}

async function finishAuth(nextPath: string) {
  clearPendingOtp(store);
  navigate(nextPath, true);
}

async function handleOutcome(
  outcome: Awaited<ReturnType<typeof client.login>>,
  nextPath: string,
  context: "login" | "oauth"
) {
  if (isTwoFactorChallenge(outcome)) {
    writePendingOtp(store, { ...outcome, nextPath });
    otpContext = context;
    navigate("/otp");
    return;
  }
  await finishAuth(nextPath);
}

async function renderLobby() {
  const session = readSession(store);
  const name = document.getElementById("lobby-user");
  const wallet = document.getElementById("lobby-wallet");
  const devices = document.getElementById("lobby-devices");
  if (name) name.textContent = session?.user.displayName || session?.user.username || "";
  if (wallet) {
    wallet.textContent = session
      ? `Xu khả dụng: ${session.wallet.available} · Xu khóa: ${session.wallet.locked}`
      : "";
  }
  try {
    const result = await client.devices();
    const refreshed = readSession(store);
    if (wallet && refreshed) {
      wallet.textContent = `Xu khả dụng: ${refreshed.wallet.available} · Xu khóa: ${refreshed.wallet.locked}`;
    }
    if (devices) devices.textContent = `Thiết bị đã lưu: ${result.devices.length}`;
  } catch (error) {
    if (devices) devices.textContent = messageForError(error);
    if (error instanceof ApiError && (error.status === 401 || error.code === "SESSION_REVOKED")) {
      navigate("/login?next=/sanh", true);
    }
  }
}

async function render() {
  const resolved = resolveRoute(location.pathname, location.search, store);
  if (resolved.redirect) {
    history.replaceState({}, "", resolved.redirect);
  }
  const path = resolved.redirect
    ? resolveRoute(new URL(resolved.redirect, location.origin).pathname, new URL(resolved.redirect, location.origin).search, store).path
    : resolved.path;
  const screen = screenForPath(path);
  showBanner("");
  showScreen(screen);
  if (screen === "otp") {
    if (!readPendingOtp(store)) {
      navigate("/login", true);
      return;
    }
    startOtp();
  }
  if (screen === "lobby") {
    await renderLobby();
  }
}

document.querySelectorAll<HTMLElement>("[data-goto]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const target = link.dataset.goto;
    if (target === "login") {
      document.querySelectorAll<HTMLFormElement>("form.screen").forEach((form) => form.reset());
      navigate("/login");
    }
    if (target === "register") navigate("/register");
    if (target === "forgot") navigate("/forgot");
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.toggle ?? "") as HTMLInputElement | null;
    if (!input) return;
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    button.textContent = hidden ? "Ẩn" : "Hiện";
  });
});

otpInputs.forEach((input, index) => {
  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "").slice(0, 1);
    if (input.value && otpInputs[index + 1]) otpInputs[index + 1].focus();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !input.value && otpInputs[index - 1]) {
      otpInputs[index - 1].focus();
    }
  });
});

resendBtn.addEventListener("click", async () => {
  const pending = readPendingOtp(store);
  if (!pending) return;
  try {
    const sent = await client.sendOtp(pending.challengeId);
    writePendingOtp(store, { ...pending, challengeId: sent.challengeId, destination: sent.destination });
    showBanner("Đã gửi lại mã OTP.", "success");
    startResend();
  } catch (error) {
    showBanner(messageForError(error));
  }
});

document.querySelector<HTMLFormElement>('form[data-screen="login"]')?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  clearErrors(form);
  showBanner("");
  const account = String(new FormData(form).get("account") ?? "").trim();
  const password = String(new FormData(form).get("password") ?? "");
  let bad = false;
  if (!account) {
    setError("login-id-error", "Vui lòng nhập tài khoản.");
    bad = true;
  }
  if (!password) {
    setError("login-pass-error", "Vui lòng nhập mật khẩu.");
    bad = true;
  }
  if (bad) return;
  setBusy(form, true);
  try {
    const outcome = await client.login(account, password);
    await handleOutcome(outcome, currentNext(), "login");
  } catch (error) {
    showBanner(messageForError(error));
  } finally {
    setBusy(form, false);
  }
});

document.querySelector<HTMLFormElement>('form[data-screen="register"]')?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  clearErrors(form);
  showBanner("");
  const username = String(new FormData(form).get("username") ?? "").trim();
  const contact = String(new FormData(form).get("contact") ?? "").trim();
  const password = String(new FormData(form).get("password") ?? "");
  const password2 = String(new FormData(form).get("password2") ?? "");
  const terms = (form.elements.namedItem("terms") as HTMLInputElement | null)?.checked;
  let bad = false;
  if (!/^[A-Za-z0-9_]{3,32}$/.test(username)) {
    setError("reg-user-error", "Username gồm 3–32 ký tự chữ, số hoặc gạch dưới.");
    bad = true;
  }
  if (!contact) {
    setError("reg-id-error", "Vui lòng nhập email hoặc số điện thoại.");
    bad = true;
  }
  if (password.length < 8) {
    setError("reg-pass-error", "Mật khẩu tối thiểu 8 ký tự.");
    bad = true;
  }
  if (password !== password2) {
    setError("reg-pass2-error", "Mật khẩu nhập lại không khớp.");
    bad = true;
  }
  if (!terms) {
    setError("reg-terms-error", "Cần đồng ý điều khoản để đăng ký.");
    bad = true;
  }
  if (bad) return;
  setBusy(form, true);
  try {
    await client.register({ username, password, ...contactPayload(contact) });
    await finishAuth("/sanh");
  } catch (error) {
    showBanner(messageForError(error));
  } finally {
    setBusy(form, false);
  }
});

document.querySelector<HTMLFormElement>('form[data-screen="forgot"]')?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  clearErrors(form);
  const contact = String(new FormData(form).get("contact") ?? "").trim();
  if (!contact) {
    setError("forgot-id-error", "Vui lòng nhập email hoặc số điện thoại.");
    return;
  }
  showBanner("API đặt lại mật khẩu chưa có. Hãy đăng nhập bằng tài khoản hiện tại.");
});

document.querySelector<HTMLFormElement>('form[data-screen="otp"]')?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const pending = readPendingOtp(store);
  const value = otpValue();
  if (!pending) {
    navigate("/login", true);
    return;
  }
  if (value.length < 6) {
    setError("otp-error", "Vui lòng nhập đủ 6 số.");
    return;
  }
  setBusy(form, true);
  try {
    await client.verifyOtp(pending.challengeId, value);
    await finishAuth(pending.nextPath || "/sanh");
  } catch (error) {
    otpInputs.forEach((input) => {
      input.value = "";
    });
    setError("otp-error", messageForError(error));
    otpInputs[0]?.focus();
  } finally {
    setBusy(form, false);
  }
});

document.querySelector<HTMLFormElement>('form[data-screen="reset"]')?.addEventListener("submit", (event) => {
  event.preventDefault();
  showBanner("API đặt lại mật khẩu chưa có. Hãy đăng nhập bằng tài khoản hiện tại.");
});

async function completeOAuth(provider: "google" | "facebook") {
  showBanner("");
  try {
    const providers = await client.listProviders();
    const info = providers.find((item) => item.name === provider);
    if (!info?.configured || !info.clientId) {
      await client.oauth(provider, "");
      return;
    }
    const token =
      provider === "google"
        ? await requestGoogleIdToken(info.clientId)
        : await requestFacebookAccessToken(info.clientId);
    const outcome = await client.oauth(provider, token);
    await handleOutcome(outcome, currentNext(), "oauth");
  } catch (error) {
    const denied = error instanceof Error && error.message.includes("chưa hoàn tất");
    showBanner(denied ? "Đăng nhập OAuth chưa hoàn tất" : messageForError(error));
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-oauth]").forEach((button) => {
  button.addEventListener("click", () => {
    const provider = button.dataset.oauth === "facebook" ? "facebook" : "google";
    void completeOAuth(provider);
  });
});

document.getElementById("lobby-logout")?.addEventListener("click", async () => {
  await client.logout();
  document.querySelectorAll<HTMLFormElement>("form.screen").forEach((form) => form.reset());
  navigate("/login", true);
});

window.addEventListener("popstate", () => {
  void render();
});

void render();
