const stage = document.getElementById("stage");
const banner = document.getElementById("banner");
const screens = [...document.querySelectorAll(".screen")];
const otpInputs = [...document.querySelectorAll("#otp-boxes input")];
const resendBtn = document.getElementById("otp-resend");

let otpContext = "login";
let resendLeft = 60;
let resendTimer = null;
let otpFails = 0;

const otpCopy = {
  login: ["Xác thực đăng nhập", "Nhập mã 6 số để hoàn tất đăng nhập."],
  register: ["Xác thực tài khoản", "Mã đã gửi tới email hoặc SĐT vừa đăng ký."],
  oauth: ["Xác thực tài khoản OAuth", "Hoàn tất liên kết tài khoản bằng mã OTP."],
  forgot: ["Xác thực để đặt lại mật khẩu", "Mã đã gửi tới 09****321."],
};

function showBanner(message, kind) {
  banner.hidden = !message;
  banner.textContent = message || "";
  banner.classList.toggle("is-success", kind === "success");
}

function clearErrors(form) {
  form.querySelectorAll(".error").forEach((node) => {
    node.textContent = "";
  });
}

function setError(id, message) {
  const node = document.getElementById(id);
  if (node) node.textContent = message;
}

function showScreen(name) {
  screens.forEach((screen) => {
    screen.classList.toggle("is-active", screen.dataset.screen === name);
  });
  document.querySelectorAll("[data-screen].chip").forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.screen === name);
  });
  showBanner("");
  if (name === "otp") startOtp();
}

function startOtp() {
  const [title, lead] = otpCopy[otpContext] || otpCopy.login;
  document.getElementById("otp-title").textContent = title;
  document.getElementById("otp-lead").textContent = lead;
  document.getElementById("otp-error").textContent = "";
  otpInputs.forEach((input) => {
    input.value = "";
  });
  otpInputs[0].focus();
  startResend();
}

function startResend() {
  resendLeft = 60;
  resendBtn.disabled = true;
  resendBtn.textContent = `Gửi lại mã sau ${resendLeft}s`;
  clearInterval(resendTimer);
  resendTimer = setInterval(() => {
    resendLeft -= 1;
    if (resendLeft <= 0) {
      clearInterval(resendTimer);
      resendBtn.disabled = false;
      resendBtn.textContent = "Gửi lại mã";
    } else {
      resendBtn.textContent = `Gửi lại mã sau ${resendLeft}s`;
    }
  }, 1000);
}

function otpValue() {
  return otpInputs.map((input) => input.value).join("");
}

document.querySelectorAll("[data-viewport]").forEach((button) => {
  button.addEventListener("click", () => {
    stage.dataset.viewport = button.dataset.viewport;
    document.querySelectorAll("[data-viewport]").forEach((item) => {
      item.classList.toggle("is-active", item === button);
    });
  });
});

document.querySelectorAll(".chip[data-screen]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.screen === "otp" && !otpContext) otpContext = "login";
    showScreen(button.dataset.screen);
  });
});

document.querySelectorAll("[data-goto]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showScreen(link.dataset.goto);
  });
});

document.querySelectorAll("[data-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.toggle);
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    button.textContent = hidden ? "Ẩn" : "Hiện";
  });
});

document.querySelectorAll("[data-oauth]").forEach((button) => {
  button.addEventListener("click", () => {
    otpContext = "oauth";
    showScreen("otp");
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

resendBtn.addEventListener("click", () => {
  showBanner("Đã gửi lại mã OTP.", "success");
  startResend();
});

document.querySelector('form[data-screen="login"]').addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  clearErrors(form);
  showBanner("");
  const account = form.account.value.trim();
  const password = form.password.value;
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
  if (password === "sai" || account === "sai") {
    showBanner("Tài khoản hoặc mật khẩu không đúng.");
    return;
  }
  if (password === "khoa") {
    showBanner("Tài khoản tạm khóa. Thử lại sau.");
    return;
  }
  if (password === "otp" || account === "otp") {
    otpContext = "login";
    showScreen("otp");
    return;
  }
  showBanner("Đăng nhập thành công. Sảnh chính thuộc task sau.", "success");
});

document.querySelector('form[data-screen="register"]').addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  clearErrors(form);
  const username = form.username.value.trim();
  const contact = form.contact.value.trim();
  const password = form.password.value;
  const password2 = form.password2.value;
  let bad = false;
  if (!/^[A-Za-z0-9_]{4,20}$/.test(username)) {
    setError("reg-user-error", "Username gồm 4–20 ký tự chữ, số hoặc gạch dưới.");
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
  if (!form.terms.checked) {
    setError("reg-terms-error", "Cần đồng ý điều khoản để đăng ký.");
    bad = true;
  }
  if (bad) return;
  otpContext = "register";
  showScreen("otp");
});

document.querySelector('form[data-screen="forgot"]').addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  clearErrors(form);
  if (!form.contact.value.trim()) {
    setError("forgot-id-error", "Vui lòng nhập email hoặc số điện thoại.");
    return;
  }
  otpContext = "forgot";
  showScreen("otp");
});

document.querySelector('form[data-screen="otp"]').addEventListener("submit", (event) => {
  event.preventDefault();
  const value = otpValue();
  if (value.length < 6) {
    setError("otp-error", "Vui lòng nhập đủ 6 số.");
    return;
  }
  if (otpFails >= 5) {
    setError("otp-error", "Bước OTP tạm khóa. Thử lại sau.");
    showBanner("Bạn đã nhập sai OTP quá số lần.");
    return;
  }
  if (value !== "123456") {
    otpFails += 1;
    otpInputs.forEach((input) => {
      input.value = "";
    });
    setError("otp-error", value === "000000" ? "Mã OTP đã hết hạn. Hãy gửi lại mã." : "Mã OTP không đúng.");
    otpInputs[0].focus();
    return;
  }
  otpFails = 0;
  if (otpContext === "forgot") {
    showScreen("reset");
    showBanner("OTP đúng. Hãy đặt mật khẩu mới.", "success");
    return;
  }
  showBanner("Xác thực OTP thành công.", "success");
});

document.querySelector('form[data-screen="reset"]').addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  clearErrors(form);
  if (form.password.value.length < 8) {
    setError("reset-pass-error", "Mật khẩu tối thiểu 8 ký tự.");
    return;
  }
  if (form.password.value !== form.password2.value) {
    setError("reset-pass2-error", "Mật khẩu nhập lại không khớp.");
    return;
  }
  showScreen("login");
  showBanner("Đã đổi mật khẩu. Hãy đăng nhập lại.", "success");
});
