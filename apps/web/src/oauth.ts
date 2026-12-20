type GoogleCredentialResponse = { credential?: string };

type GoogleAccounts = {
  id: {
    initialize(config: {
      client_id: string;
      callback: (response: GoogleCredentialResponse) => void;
      auto_select?: boolean;
      cancel_on_tap_outside?: boolean;
    }): void;
    prompt(listener?: (notification: { isNotDisplayed(): boolean; isSkippedMoment(): boolean }) => void): void;
  };
};

type FacebookSdk = {
  init(config: { appId: string; cookie?: boolean; xfbml?: boolean; version: string }): void;
  login(
    callback: (response: { authResponse?: { accessToken?: string } | null; status?: string }) => void,
    options?: { scope?: string }
  ): void;
};

declare global {
  interface Window {
    google?: { accounts: GoogleAccounts };
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

function loadScript(src: string, id: string): Promise<void> {
  const existing = document.getElementById(id);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = id;
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Không tải được ${src}`));
    document.head.appendChild(script);
  });
}

export async function requestGoogleIdToken(clientId: string): Promise<string> {
  await loadScript("https://accounts.google.com/gsi/client", "google-gsi");
  const google = window.google;
  if (!google?.accounts?.id) {
    throw new Error("Google Identity Services chưa sẵn sàng");
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    google.accounts.id.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      callback(response) {
        if (settled) return;
        settled = true;
        if (response.credential) resolve(response.credential);
        else reject(new Error("Đăng nhập OAuth chưa hoàn tất"));
      }
    });
    google.accounts.id.prompt((notification) => {
      if (settled) return;
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        settled = true;
        reject(new Error("Đăng nhập OAuth chưa hoàn tất"));
      }
    });
  });
}

export async function requestFacebookAccessToken(appId: string): Promise<string> {
  await loadScript("https://connect.facebook.net/en_US/sdk.js", "facebook-jssdk");
  await new Promise<void>((resolve) => {
    if (window.FB) {
      resolve();
      return;
    }
    window.fbAsyncInit = () => resolve();
    window.setTimeout(() => resolve(), 1500);
  });
  const fb = window.FB;
  if (!fb) throw new Error("Facebook SDK chưa sẵn sàng");
  fb.init({ appId, cookie: false, xfbml: false, version: "v21.0" });
  return new Promise((resolve, reject) => {
    fb.login(
      (response) => {
        const token = response.authResponse?.accessToken;
        if (token) resolve(token);
        else reject(new Error("Đăng nhập OAuth chưa hoàn tất"));
      },
      { scope: "email,public_profile" }
    );
  });
}
