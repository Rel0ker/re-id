"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { HiOutlineKey } from "react-icons/hi2";
import { FcGoogle } from "react-icons/fc";
import { MdOutlineMail, MdOutlinePin } from "react-icons/md";
import { SiTelegram, SiVk, SiYandexcloud } from "react-icons/si";
import { TbFingerprint } from "react-icons/tb";

import { AdminShell } from "@/components/admin/admin-shell";
import type { AppRow, AppsResponse } from "@/components/admin/types";
import { useAdminSession } from "@/components/admin/use-admin-session";

type MethodKey =
  | "email_magic_link"
  | "password"
  | "oauth_yandex"
  | "oauth_google"
  | "oauth_vk"
  | "telegram_bot"
  | "passkeys"
  | "totp";

const AUTH_METHODS: Array<{
  key: MethodKey;
  title: string;
  subtitle: string;
  serviceColor: string;
  serviceTextOnSolid: string;
}> = [
  {
    key: "email_magic_link",
    title: "Email magic-link",
    subtitle: "Вход по ссылке из письма",
    serviceColor: "#2563eb",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "password",
    title: "Логин + пароль",
    subtitle: "Классический вход",
    serviceColor: "#111827",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "oauth_yandex",
    title: "Яндекс ID",
    subtitle: "OAuth-провайдер",
    serviceColor: "#ef3124",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "oauth_google",
    title: "Google",
    subtitle: "OAuth-провайдер",
    serviceColor: "#4285f4",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "oauth_vk",
    title: "VK",
    subtitle: "OAuth-провайдер",
    serviceColor: "#0077ff",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "telegram_bot",
    title: "Telegram",
    subtitle: "Бот / deep-link",
    serviceColor: "#27a7e7",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "passkeys",
    title: "Passkeys",
    subtitle: "WebAuthn",
    serviceColor: "#0f766e",
    serviceTextOnSolid: "#ffffff",
  },
  {
    key: "totp",
    title: "TOTP",
    subtitle: "Код из приложения",
    serviceColor: "#7c3aed",
    serviceTextOnSolid: "#ffffff",
  },
];

const METHOD_LABELS: Record<string, string> = AUTH_METHODS.reduce(
  (acc, m) => ({ ...acc, [m.key]: m.title }),
  {},
);

const DEFAULT_METHODS: Record<MethodKey, boolean> = {
  email_magic_link: true,
  password: true,
  oauth_yandex: false,
  oauth_google: false,
  oauth_vk: false,
  telegram_bot: false,
  passkeys: false,
  totp: false,
};

const DEFAULT_LOGIN_TEXTS = {
  title: "Вход в приложение",
  subtitle: "Выберите удобный способ входа",
  password_section_title: "Вход по логину и паролю",
  password_submit: "Войти по паролю",
  email_placeholder: "email",
  password_placeholder: "password",
  no_methods: "Выберите хотя бы один метод для предпросмотра.",
};
type LoginTexts = typeof DEFAULT_LOGIN_TEXTS;

const BUILDER_DRAFT_KEY = "reid:apps-builder-draft:v1";

type CreatedAppGuide = {
  id: string;
  name: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  postLogoutRedirectUri: string;
  embedAllowedOrigin: string;
};

function normalizeMethodEnabled(input: unknown): Record<MethodKey, boolean> {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return AUTH_METHODS.reduce(
    (acc, m) => ({ ...acc, [m.key]: Boolean(raw[m.key]) }),
    {} as Record<MethodKey, boolean>,
  );
}

function parseThemeForBuilder(theme: unknown) {
  const parsed = theme && typeof theme === "object" ? (theme as Record<string, unknown>) : {};
  const loginPage =
    parsed.login_page && typeof parsed.login_page === "object"
      ? (parsed.login_page as Record<string, unknown>)
      : {};
  const buttons =
    parsed.buttons && typeof parsed.buttons === "object"
      ? (parsed.buttons as Record<string, unknown>)
      : {};
  const typography =
    parsed.typography && typeof parsed.typography === "object"
      ? (parsed.typography as Record<string, unknown>)
      : {};
  const layout =
    parsed.layout && typeof parsed.layout === "object"
      ? (parsed.layout as Record<string, unknown>)
      : {};
  const embed =
    parsed.embed && typeof parsed.embed === "object"
      ? (parsed.embed as Record<string, unknown>)
      : {};
  const brand =
    loginPage.brand && typeof loginPage.brand === "object"
      ? (loginPage.brand as Record<string, unknown>)
      : {};
  const texts =
    loginPage.texts && typeof loginPage.texts === "object"
      ? (loginPage.texts as Record<string, unknown>)
      : {};
  const labels =
    loginPage.method_labels && typeof loginPage.method_labels === "object"
      ? (loginPage.method_labels as Record<string, unknown>)
      : {};
  const parsedTexts: Partial<LoginTexts> = {};
  (Object.keys(DEFAULT_LOGIN_TEXTS) as Array<keyof LoginTexts>).forEach((k) => {
    const v = texts[k];
    if (typeof v === "string") {
      parsedTexts[k] = v;
    }
  });
  const parsedMethodLabels: Partial<Record<MethodKey, string>> = {};
  AUTH_METHODS.forEach((m) => {
    const v = labels[m.key];
    if (typeof v === "string") {
      parsedMethodLabels[m.key] = v;
    }
  });

  return {
    pageBg: typeof loginPage.background === "string" ? loginPage.background : null,
    cardBg: typeof loginPage.card_background === "string" ? loginPage.card_background : null,
    cardBorderColor:
      typeof loginPage.card_border_color === "string" ? loginPage.card_border_color : null,
    cardRadius: typeof loginPage.card_radius_px === "number" ? loginPage.card_radius_px : null,
    brandColor: typeof loginPage.brand_color === "string" ? loginPage.brand_color : null,
    titleColor: typeof loginPage.title_color === "string" ? loginPage.title_color : null,
    subtitleColor: typeof loginPage.subtitle_color === "string" ? loginPage.subtitle_color : null,
    brandMode:
      brand.mode === "name" || brand.mode === "logo" ? (brand.mode as "name" | "logo") : null,
    brandName: typeof brand.name === "string" ? brand.name : null,
    brandLogoUrl: typeof brand.logo_url === "string" ? brand.logo_url : null,
    loginTexts: parsedTexts,
    methodLabels: parsedMethodLabels,
    buttonVariant:
      buttons.variant === "solid" || buttons.variant === "outline" || buttons.variant === "soft"
        ? (buttons.variant as "solid" | "outline" | "soft")
        : null,
    buttonBg: typeof buttons.background === "string" ? buttons.background : null,
    buttonText: typeof buttons.text === "string" ? buttons.text : null,
    buttonRadius: typeof buttons.radius_px === "number" ? buttons.radius_px : null,
    buttonFontSize: typeof buttons.font_size_px === "number" ? buttons.font_size_px : null,
    buttonPaddingY: typeof buttons.padding_y_px === "number" ? buttons.padding_y_px : null,
    buttonPaddingX: typeof buttons.padding_x_px === "number" ? buttons.padding_x_px : null,
    buttonShadow:
      typeof buttons.shadow_strength === "number" ? buttons.shadow_strength : null,
    buttonGap: typeof buttons.gap_px === "number" ? buttons.gap_px : null,
    serviceColorButtons:
      typeof buttons.use_service_colors === "boolean" ? buttons.use_service_colors : null,
    fontFamily:
      typography.font_family === "system" ||
      typography.font_family === "inter" ||
      typography.font_family === "mono"
        ? (typography.font_family as "system" | "inter" | "mono")
        : null,
    contentAlign:
      layout.align === "left" || layout.align === "center"
        ? (layout.align as "left" | "center")
        : null,
    embedAllowedOrigin:
      typeof embed.allowed_origin === "string" ? embed.allowed_origin : null,
  };
}

function toLines(input: string): string[] {
  return input
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

function rangeProgress(value: number, min: number, max: number): string {
  const span = max - min;
  if (span <= 0) return "0%";
  const pct = ((value - min) / span) * 100;
  return `${Math.max(0, Math.min(100, pct)).toFixed(0)}%`;
}

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace("#", "");
  if (normalized.length !== 6) return "rgba(0,0,0,0.08)";
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return "rgba(0,0,0,0.08)";
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-left hover:bg-zinc-50"
      aria-pressed={checked}
    >
      <span>
        <span className="block text-sm font-medium text-zinc-800">{label}</span>
        {hint ? <span className="block text-xs text-zinc-500">{hint}</span> : null}
      </span>
      <span
        className={`inline-flex min-w-14 justify-center rounded-full px-2.5 py-1 text-xs font-semibold ${
          checked
            ? "bg-emerald-100 text-emerald-800"
            : "bg-zinc-100 text-zinc-600"
        }`}
      >
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}

function MethodSelector({
  methodKey,
  title,
  subtitle,
  enabled,
  onToggle,
}: {
  methodKey: MethodKey;
  title: string;
  subtitle: string;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`rounded-xl border px-3 py-2 text-left transition ${
        enabled
          ? "border-emerald-300 bg-emerald-50"
          : "border-zinc-200 bg-white hover:bg-zinc-50"
      }`}
      aria-pressed={enabled}
    >
      <div className="flex items-start gap-2">
        <span
          className={`inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 ${
            methodKey === "oauth_google" ? "bg-white" : "bg-zinc-50"
          }`}
        >
          {renderMethodIcon(methodKey)}
        </span>
        <span>
          <p className="text-sm font-medium text-zinc-800">{title}</p>
          <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
        </span>
      </div>
    </button>
  );
}

function methodButtonStyles(
  variant: "solid" | "outline" | "soft",
  bg: string,
  text: string,
): { background: string; color: string; borderColor: string } {
  if (variant === "outline") {
    return {
      background: "#ffffff",
      color: bg,
      borderColor: bg,
    };
  }
  if (variant === "soft") {
    return {
      background: hexToRgba(bg, 0.12),
      color: bg,
      borderColor: hexToRgba(bg, 0.22),
    };
  }
  return { background: bg, color: text, borderColor: bg };
}

function getActiveMethods(loginMethods: Record<string, unknown>): string[] {
  return Object.entries(loginMethods)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => METHOD_LABELS[k] ?? k);
}

function methodByLabel(label: string) {
  return AUTH_METHODS.find((x) => x.title === label);
}

function iconBadgeClass(key: MethodKey): string {
  if (key === "oauth_google") return "bg-white shadow-sm";
  return "bg-black/10";
}

function renderMethodIcon(key: MethodKey) {
  if (key === "email_magic_link") {
    return <MdOutlineMail className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "password") {
    return <HiOutlineKey className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "oauth_yandex") {
    return <SiYandexcloud className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "oauth_google") {
    return <FcGoogle className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "oauth_vk") {
    return <SiVk className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "telegram_bot") {
    return <SiTelegram className="h-4 w-4" aria-hidden="true" />;
  }
  if (key === "passkeys") {
    return <TbFingerprint className="h-4 w-4" aria-hidden="true" />;
  }
  return <MdOutlinePin className="h-4 w-4" aria-hidden="true" />;
}

export default function AdminAppsPage() {
  const { me, phase, switchBusy, switchOrg, logout } = useAdminSession();
  const [appsSection, setAppsSection] = useState<"list" | "create">("list");
  const [apps, setApps] = useState<AppRow[]>([]);
  const [appsPhase, setAppsPhase] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [newAppName, setNewAppName] = useState("");
  const [newAppRedirects, setNewAppRedirects] = useState("");
  const [newAppPostLogoutRedirects, setNewAppPostLogoutRedirects] =
    useState("");
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceHTML, setMaintenanceHTML] = useState(
    "<h1>Технические работы</h1><p>Попробуйте позже.</p>",
  );
  const [adminsOnlyLogin, setAdminsOnlyLogin] = useState(false);
  const [methodEnabled, setMethodEnabled] = useState<Record<MethodKey, boolean>>(
    DEFAULT_METHODS,
  );
  const [requireMFA, setRequireMFA] = useState(false);
  const [forceCaptchaOnLogin, setForceCaptchaOnLogin] = useState(false);
  const [buttonBg, setButtonBg] = useState("#111827");
  const [buttonText, setButtonText] = useState("#ffffff");
  const [buttonVariant, setButtonVariant] = useState<
    "solid" | "outline" | "soft"
  >("solid");
  const [buttonRadius, setButtonRadius] = useState(12);
  const [buttonFontSize, setButtonFontSize] = useState(14);
  const [buttonPaddingY, setButtonPaddingY] = useState(10);
  const [buttonPaddingX, setButtonPaddingX] = useState(14);
  const [buttonShadow, setButtonShadow] = useState(10);
  const [buttonGap, setButtonGap] = useState(8);
  const [serviceColorButtons, setServiceColorButtons] = useState(false);
  const [pageBg, setPageBg] = useState("#f4f4f5");
  const [cardBg, setCardBg] = useState("#ffffff");
  const [cardBorderColor, setCardBorderColor] = useState("#e4e4e7");
  const [cardRadius, setCardRadius] = useState(12);
  const [cardShadow, setCardShadow] = useState(12);
  const [fontFamily, setFontFamily] = useState<"system" | "inter" | "mono">(
    "system",
  );
  const [contentAlign, setContentAlign] = useState<"left" | "center">("center");
  const [brandColor, setBrandColor] = useState("#71717a");
  const [titleColor, setTitleColor] = useState("#27272a");
  const [subtitleColor, setSubtitleColor] = useState("#71717a");
  const [brandMode, setBrandMode] = useState<"name" | "logo">("name");
  const [brandName, setBrandName] = useState("");
  const [brandLogoUrl, setBrandLogoUrl] = useState("");
  const [loginTexts, setLoginTexts] = useState<LoginTexts>(DEFAULT_LOGIN_TEXTS);
  const [methodLabels, setMethodLabels] = useState<Record<MethodKey, string>>(
    () =>
      AUTH_METHODS.reduce(
        (acc, m) => ({ ...acc, [m.key]: m.title }),
        {} as Record<MethodKey, string>,
      ),
  );
  const [builderStatus, setBuilderStatus] = useState("");
  const [appSubmitBusy, setAppSubmitBusy] = useState(false);
  const [lastClientSecret, setLastClientSecret] = useState("");
  const [appMessage, setAppMessage] = useState("");
  const [createdGuide, setCreatedGuide] = useState<CreatedAppGuide | null>(null);
  const [editingAppId, setEditingAppId] = useState<string | null>(null);
  const [editingClientId, setEditingClientId] = useState("");
  const [embedAllowedOrigin, setEmbedAllowedOrigin] = useState("");
  const appOrigin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  const loadApps = useCallback(async () => {
    setAppsPhase("loading");
    try {
      const res = await fetch("/api/auth/apps", { cache: "no-store" });
      if (!res.ok) {
        setApps([]);
        setAppsPhase("error");
        return;
      }
      const data = (await res.json()) as AppsResponse;
      setApps(Array.isArray(data.applications) ? data.applications : []);
      setAppsPhase("ready");
    } catch {
      setApps([]);
      setAppsPhase("error");
    }
  }, []);

  useEffect(() => {
    if (phase !== "ready" || !me?.org_id) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadApps();
  }, [phase, me?.org_id, loadApps]);

  const loginMethodsPayload = useMemo(
    () =>
      AUTH_METHODS.reduce<Record<string, boolean>>(
        (acc, m) => ({ ...acc, [m.key]: Boolean(methodEnabled[m.key]) }),
        {},
      ),
    [methodEnabled],
  );

  const methodLabelsPayload = useMemo(
    () =>
      AUTH_METHODS.reduce<Record<string, string>>(
        (acc, m) => ({
          ...acc,
          [m.key]: (methodLabels[m.key] ?? m.title).trim() || m.title,
        }),
        {},
      ),
    [methodLabels],
  );

  const themePayload = useMemo(
    () => ({
      login_page: {
        background: pageBg,
        card_background: cardBg,
        card_border_color: cardBorderColor,
        card_radius_px: cardRadius,
        brand_color: brandColor,
        title_color: titleColor,
        subtitle_color: subtitleColor,
        brand: {
          mode: brandMode,
          name: brandName.trim(),
          logo_url: brandLogoUrl.trim(),
        },
        texts: {
          ...loginTexts,
        },
        method_labels: {
          ...methodLabelsPayload,
        },
      },
      buttons: {
        variant: buttonVariant,
        background: buttonBg,
        text: buttonText,
        radius_px: buttonRadius,
        font_size_px: buttonFontSize,
        padding_y_px: buttonPaddingY,
        padding_x_px: buttonPaddingX,
        shadow_strength: buttonShadow,
        gap_px: buttonGap,
        use_service_colors: serviceColorButtons,
      },
      typography: {
        font_family: fontFamily,
      },
      layout: {
        align: contentAlign,
      },
      embed: {
        allowed_origin: embedAllowedOrigin.trim(),
      },
    }),
    [
      pageBg,
      cardBg,
      cardBorderColor,
      cardRadius,
      brandColor,
      titleColor,
      subtitleColor,
      brandMode,
      brandName,
      brandLogoUrl,
      loginTexts,
      methodLabelsPayload,
      buttonVariant,
      buttonBg,
      buttonText,
      buttonRadius,
      buttonFontSize,
      buttonPaddingY,
      buttonPaddingX,
      buttonShadow,
      buttonGap,
      serviceColorButtons,
      fontFamily,
      contentAlign,
      embedAllowedOrigin,
    ],
  );

  const riskPolicyPayload = useMemo(
    () => ({
      require_mfa: requireMFA,
      force_captcha_on_login: forceCaptchaOnLogin,
    }),
    [requireMFA, forceCaptchaOnLogin],
  );

  const selectedMethodCount = Object.values(methodEnabled).filter(Boolean).length;
  const redirectCount = toLines(newAppRedirects).length;
  const postLogoutCount = toLines(newAppPostLogoutRedirects).length;
  const previewMethods = AUTH_METHODS.filter((m) => methodEnabled[m.key]);
  const previewButtonPalette = methodButtonStyles(
    buttonVariant,
    buttonBg,
    buttonText,
  );
  const previewFontClass =
    fontFamily === "mono"
      ? "font-mono"
      : fontFamily === "inter"
        ? "font-sans"
        : "";
  const previewAlignClass = contentAlign === "left" ? "text-left" : "text-center";
  const isEditing = Boolean(editingAppId);

  function resetBuilderForCreate() {
    setEditingAppId(null);
    setEditingClientId("");
    setNewAppName("");
    setNewAppRedirects("");
    setNewAppPostLogoutRedirects("");
    setMaintenanceEnabled(false);
    setMaintenanceHTML("<h1>Технические работы</h1><p>Попробуйте позже.</p>");
    setAdminsOnlyLogin(false);
    setRequireMFA(false);
    setForceCaptchaOnLogin(false);
    setMethodEnabled(DEFAULT_METHODS);
    setMethodLabels(
      AUTH_METHODS.reduce(
        (acc, m) => ({ ...acc, [m.key]: m.title }),
        {} as Record<MethodKey, string>,
      ),
    );
    setButtonBg("#111827");
    setButtonText("#ffffff");
    setButtonVariant("solid");
    setButtonRadius(12);
    setButtonFontSize(14);
    setButtonPaddingY(10);
    setButtonPaddingX(14);
    setButtonShadow(10);
    setButtonGap(8);
    setServiceColorButtons(false);
    setPageBg("#f4f4f5");
    setCardBg("#ffffff");
    setCardBorderColor("#e4e4e7");
    setCardRadius(12);
    setCardShadow(12);
    setFontFamily("system");
    setContentAlign("center");
    setBrandColor("#71717a");
    setTitleColor("#27272a");
    setSubtitleColor("#71717a");
    setBrandMode("name");
    setBrandName("");
    setBrandLogoUrl("");
    setEmbedAllowedOrigin("");
    setLoginTexts(DEFAULT_LOGIN_TEXTS);
    setBuilderStatus("");
  }

  function openEditorForApp(app: AppRow) {
    const normalizedMethods = normalizeMethodEnabled(app.login_methods);
    const parsedTheme = parseThemeForBuilder(app.theme);
    const risk =
      app.risk_policy && typeof app.risk_policy === "object"
        ? (app.risk_policy as Record<string, unknown>)
        : {};
    setEditingAppId(app.id);
    setEditingClientId(app.client_id);
    setNewAppName(app.name ?? "");
    setNewAppRedirects((app.redirect_uris ?? []).join("\n"));
    setNewAppPostLogoutRedirects((app.post_logout_redirect_uris ?? []).join("\n"));
    setMaintenanceEnabled(Boolean(app.maintenance_mode));
    setMaintenanceHTML(
      app.maintenance_html?.trim() || "<h1>Технические работы</h1><p>Попробуйте позже.</p>",
    );
    setAdminsOnlyLogin(Boolean(app.admins_only_login));
    setMethodEnabled(normalizedMethods);
    setRequireMFA(Boolean(risk.require_mfa));
    setForceCaptchaOnLogin(Boolean(risk.force_captcha_on_login));
    if (parsedTheme.pageBg) setPageBg(parsedTheme.pageBg);
    if (parsedTheme.cardBg) setCardBg(parsedTheme.cardBg);
    if (parsedTheme.cardBorderColor) setCardBorderColor(parsedTheme.cardBorderColor);
    if (typeof parsedTheme.cardRadius === "number") setCardRadius(parsedTheme.cardRadius);
    if (parsedTheme.brandColor) setBrandColor(parsedTheme.brandColor);
    if (parsedTheme.titleColor) setTitleColor(parsedTheme.titleColor);
    if (parsedTheme.subtitleColor) setSubtitleColor(parsedTheme.subtitleColor);
    if (parsedTheme.brandMode) setBrandMode(parsedTheme.brandMode);
    if (typeof parsedTheme.brandName === "string") setBrandName(parsedTheme.brandName);
    if (typeof parsedTheme.brandLogoUrl === "string") setBrandLogoUrl(parsedTheme.brandLogoUrl);
    if (parsedTheme.buttonVariant) setButtonVariant(parsedTheme.buttonVariant);
    if (parsedTheme.buttonBg) setButtonBg(parsedTheme.buttonBg);
    if (parsedTheme.buttonText) setButtonText(parsedTheme.buttonText);
    if (typeof parsedTheme.buttonRadius === "number") setButtonRadius(parsedTheme.buttonRadius);
    if (typeof parsedTheme.buttonFontSize === "number") {
      setButtonFontSize(parsedTheme.buttonFontSize);
    }
    if (typeof parsedTheme.buttonPaddingY === "number") {
      setButtonPaddingY(parsedTheme.buttonPaddingY);
    }
    if (typeof parsedTheme.buttonPaddingX === "number") {
      setButtonPaddingX(parsedTheme.buttonPaddingX);
    }
    if (typeof parsedTheme.buttonShadow === "number") setButtonShadow(parsedTheme.buttonShadow);
    if (typeof parsedTheme.buttonGap === "number") setButtonGap(parsedTheme.buttonGap);
    if (typeof parsedTheme.serviceColorButtons === "boolean") {
      setServiceColorButtons(parsedTheme.serviceColorButtons);
    }
    if (parsedTheme.fontFamily) setFontFamily(parsedTheme.fontFamily);
    if (parsedTheme.contentAlign) setContentAlign(parsedTheme.contentAlign);
    if (typeof parsedTheme.embedAllowedOrigin === "string") {
      setEmbedAllowedOrigin(parsedTheme.embedAllowedOrigin);
    } else {
      setEmbedAllowedOrigin("");
    }
    setLoginTexts((prev) => ({ ...prev, ...parsedTheme.loginTexts }));
    setMethodLabels(() =>
      AUTH_METHODS.reduce(
        (acc, m) => {
          const fromTheme = parsedTheme.methodLabels[m.key];
          const title =
            typeof fromTheme === "string" && fromTheme.trim().length > 0
              ? fromTheme
              : m.title;
          return { ...acc, [m.key]: title };
        },
        {} as Record<MethodKey, string>,
      ),
    );
    setAppsSection("create");
    setCreatedGuide(null);
    setLastClientSecret("");
    setAppMessage(`Режим редактирования: ${app.name}`);
    setBuilderStatus("Загружены настройки приложения.");
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(BUILDER_DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as Record<string, unknown>;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (typeof draft.newAppName === "string") setNewAppName(draft.newAppName);
      if (typeof draft.newAppRedirects === "string") {
        setNewAppRedirects(draft.newAppRedirects);
      }
      if (typeof draft.newAppPostLogoutRedirects === "string") {
        setNewAppPostLogoutRedirects(draft.newAppPostLogoutRedirects);
      }
      if (typeof draft.maintenanceEnabled === "boolean") {
        setMaintenanceEnabled(draft.maintenanceEnabled);
      }
      if (typeof draft.adminsOnlyLogin === "boolean") {
        setAdminsOnlyLogin(draft.adminsOnlyLogin);
      }
      if (typeof draft.requireMFA === "boolean") setRequireMFA(draft.requireMFA);
      if (typeof draft.forceCaptchaOnLogin === "boolean") {
        setForceCaptchaOnLogin(draft.forceCaptchaOnLogin);
      }
      if (typeof draft.buttonBg === "string") setButtonBg(draft.buttonBg);
      if (typeof draft.buttonText === "string") setButtonText(draft.buttonText);
      if (
        draft.buttonVariant === "solid" ||
        draft.buttonVariant === "outline" ||
        draft.buttonVariant === "soft"
      ) {
        setButtonVariant(draft.buttonVariant);
      }
      if (typeof draft.buttonRadius === "number") setButtonRadius(draft.buttonRadius);
      if (typeof draft.buttonFontSize === "number") {
        setButtonFontSize(draft.buttonFontSize);
      }
      if (typeof draft.buttonPaddingY === "number") {
        setButtonPaddingY(draft.buttonPaddingY);
      }
      if (typeof draft.buttonPaddingX === "number") {
        setButtonPaddingX(draft.buttonPaddingX);
      }
      if (typeof draft.buttonShadow === "number") setButtonShadow(draft.buttonShadow);
      if (typeof draft.buttonGap === "number") setButtonGap(draft.buttonGap);
      if (typeof draft.serviceColorButtons === "boolean") {
        setServiceColorButtons(draft.serviceColorButtons);
      }
      if (typeof draft.pageBg === "string") setPageBg(draft.pageBg);
      if (typeof draft.cardBg === "string") setCardBg(draft.cardBg);
      if (typeof draft.cardBorderColor === "string") {
        setCardBorderColor(draft.cardBorderColor);
      }
      if (typeof draft.cardRadius === "number") setCardRadius(draft.cardRadius);
      if (typeof draft.cardShadow === "number") setCardShadow(draft.cardShadow);
      if (
        draft.fontFamily === "system" ||
        draft.fontFamily === "inter" ||
        draft.fontFamily === "mono"
      ) {
        setFontFamily(draft.fontFamily);
      }
      if (draft.contentAlign === "left" || draft.contentAlign === "center") {
        setContentAlign(draft.contentAlign);
      }
      if (typeof draft.brandColor === "string") setBrandColor(draft.brandColor);
      if (typeof draft.titleColor === "string") setTitleColor(draft.titleColor);
      if (typeof draft.subtitleColor === "string") setSubtitleColor(draft.subtitleColor);
      if (draft.brandMode === "name" || draft.brandMode === "logo") {
        setBrandMode(draft.brandMode);
      }
      if (typeof draft.brandName === "string") setBrandName(draft.brandName);
      if (typeof draft.brandLogoUrl === "string") setBrandLogoUrl(draft.brandLogoUrl);
      if (draft.loginTexts && typeof draft.loginTexts === "object") {
        setLoginTexts((prev) => ({ ...prev, ...(draft.loginTexts as typeof prev) }));
      }
      if (draft.methodEnabled && typeof draft.methodEnabled === "object") {
        setMethodEnabled((prev) => ({ ...prev, ...(draft.methodEnabled as typeof prev) }));
      }
      if (draft.methodLabels && typeof draft.methodLabels === "object") {
        setMethodLabels((prev) => ({
          ...prev,
          ...(draft.methodLabels as Record<MethodKey, string>),
        }));
      }
      setBuilderStatus("Черновик конструктора загружен.");
    } catch {
      setBuilderStatus("");
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isEditing) return;
    const draft = {
      newAppName,
      newAppRedirects,
      newAppPostLogoutRedirects,
      maintenanceEnabled,
      adminsOnlyLogin,
      requireMFA,
      forceCaptchaOnLogin,
      methodEnabled,
      buttonBg,
      buttonText,
      buttonVariant,
      buttonRadius,
      buttonFontSize,
      buttonPaddingY,
      buttonPaddingX,
      buttonShadow,
      buttonGap,
      serviceColorButtons,
      pageBg,
      cardBg,
      cardBorderColor,
      cardRadius,
      cardShadow,
      fontFamily,
      contentAlign,
      brandColor,
      titleColor,
      subtitleColor,
      brandMode,
      brandName,
      brandLogoUrl,
      embedAllowedOrigin,
      loginTexts,
      methodLabels,
    };
    window.localStorage.setItem(BUILDER_DRAFT_KEY, JSON.stringify(draft));
  }, [
    newAppName,
    newAppRedirects,
    newAppPostLogoutRedirects,
    maintenanceEnabled,
    adminsOnlyLogin,
    requireMFA,
    forceCaptchaOnLogin,
    methodEnabled,
    buttonBg,
    buttonText,
    buttonVariant,
    buttonRadius,
    buttonFontSize,
    buttonPaddingY,
    buttonPaddingX,
    buttonShadow,
    buttonGap,
    serviceColorButtons,
    pageBg,
    cardBg,
    cardBorderColor,
    cardRadius,
    cardShadow,
    fontFamily,
    contentAlign,
    brandColor,
    titleColor,
    subtitleColor,
    brandMode,
    brandName,
    brandLogoUrl,
    embedAllowedOrigin,
    loginTexts,
    methodLabels,
    isEditing,
  ]);

  async function saveBuilder() {
    const name = newAppName.trim();
    if (name.length < 2) {
      setAppMessage("Введите название приложения (минимум 2 символа).");
      return;
    }
    if (selectedMethodCount === 0) {
      setAppMessage("Выберите хотя бы один метод авторизации.");
      return;
    }
    const redirects = toLines(newAppRedirects);
    if (redirects.length === 0) {
      setAppMessage("Добавьте хотя бы один Redirect URI.");
      return;
    }
    const postLogoutRedirects = toLines(newAppPostLogoutRedirects);

    setAppSubmitBusy(true);
    setAppMessage("");
    if (!isEditing) {
      setLastClientSecret("");
      setCreatedGuide(null);
    }
    try {
      const targetUrl = isEditing && editingAppId ? `/api/auth/apps/${editingAppId}` : "/api/auth/apps";
      const method = isEditing ? "PUT" : "POST";
      const res = await fetch(targetUrl, {
        method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name,
          redirect_uris: redirects,
          post_logout_redirect_uris: postLogoutRedirects,
          maintenance_mode: maintenanceEnabled,
          maintenance_html: maintenanceHTML,
          admins_only_login: adminsOnlyLogin,
          login_methods: loginMethodsPayload,
          theme: themePayload,
          risk_policy: riskPolicyPayload,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as AppsResponse;
      if (!res.ok || !data.ok) {
        setAppMessage(isEditing ? "Не удалось сохранить изменения." : "Не удалось создать приложение.");
        return;
      }
      if (isEditing) {
        setAppMessage("Настройки приложения сохранены.");
      } else {
        resetBuilderForCreate();
        if (typeof window !== "undefined") {
          window.localStorage.removeItem(BUILDER_DRAFT_KEY);
        }
        setLastClientSecret(
          typeof data.client_secret === "string" ? data.client_secret : "",
        );
        setCreatedGuide({
          id: typeof data.id === "string" ? data.id : "",
          name,
          clientId: typeof data.client_id === "string" ? data.client_id : "",
          clientSecret: typeof data.client_secret === "string" ? data.client_secret : "",
          redirectUri: redirects[0] ?? "",
          postLogoutRedirectUri: postLogoutRedirects[0] ?? "",
          embedAllowedOrigin: embedAllowedOrigin.trim(),
        });
        setAppMessage("Приложение создано.");
      }
      setAppsSection("list");
      await loadApps();
    } finally {
      setAppSubmitBusy(false);
    }
  }

  async function setMaintenance(appId: string, enabled: boolean, html: string) {
    const res = await fetch(`/api/auth/apps/${appId}/maintenance`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ enabled, html }),
    });
    if (!res.ok) {
      setAppMessage("Не удалось обновить maintenance-режим.");
      return;
    }
    setAppMessage("");
    await loadApps();
  }

  if (phase !== "ready" || !me) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-linear-to-b from-zinc-50 to-zinc-100 px-4 py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-800" />
        <p className="mt-4 text-sm text-zinc-600">Загрузка…</p>
      </div>
    );
  }

  return (
    <AdminShell
      me={me}
      switchBusy={switchBusy}
      onSwitchOrg={(orgId) => void switchOrg(orgId)}
      onLogout={() => void logout()}
    >
      <h1 className="text-2xl font-semibold tracking-tight">Приложения OAuth</h1>
      <p className="mt-2 text-sm text-zinc-600">
        Управляйте уже созданными приложениями и создавайте новые через отдельный
        подраздел конструктора.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAppsSection("list")}
          className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
            appsSection === "list"
              ? "border-zinc-900 bg-zinc-900 text-white"
              : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
          }`}
        >
          Уже созданные
        </button>
        <button
          type="button"
          onClick={() => {
            if (!isEditing) {
              resetBuilderForCreate();
            }
            setAppsSection("create");
          }}
          className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
            appsSection === "create"
              ? "border-zinc-900 bg-zinc-900 text-white"
              : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50"
          }`}
        >
          Создать новое
        </button>
      </div>

      {appsSection === "create" ? (
      <div className="mt-6 grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 lg:pr-[420px]">
        <div className="grid gap-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-zinc-800">
                {isEditing ? "Редактирование приложения" : "Создание нового приложения"}
              </p>
              <p className="text-xs text-zinc-500">
                {isEditing
                  ? `Client ID: ${editingClientId || "—"}`
                  : "Заполните параметры и сохраните конфигурацию."}
              </p>
            </div>
            {isEditing ? (
              <button
                type="button"
                onClick={() => {
                  resetBuilderForCreate();
                  setAppMessage("Режим редактирования выключен.");
                }}
                className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Отменить редактирование
              </button>
            ) : null}
          </div>
        </div>
        <div className="grid items-start gap-3 md:grid-cols-2">
          <div className="grid gap-3 self-start">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Название приложения
              </label>
              <input
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
                placeholder="Например: CRM Portal"
                value={newAppName}
                onChange={(e) => setNewAppName(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-zinc-500">
                <span>Redirect URI</span>
                <span className="normal-case text-zinc-400">{redirectCount} шт.</span>
              </label>
              <textarea
                className="min-h-24 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
                placeholder="https://app.example.com/callback"
                value={newAppRedirects}
                onChange={(e) => setNewAppRedirects(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-zinc-500">
                <span>Post-logout URI</span>
                <span className="normal-case text-zinc-400">{postLogoutCount} шт.</span>
              </label>
              <textarea
                className="min-h-20 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
                placeholder="https://app.example.com/logged-out"
                value={newAppPostLogoutRedirects}
                onChange={(e) => setNewAppPostLogoutRedirects(e.target.value)}
              />
            </div>
          </div>
          <div className="grid content-start gap-3 self-start">
            <Toggle
              label="Только администраторы"
              hint="Вход разрешен только admin/owner/platform_admin"
              checked={adminsOnlyLogin}
              onChange={setAdminsOnlyLogin}
            />
            <Toggle
              label="Maintenance при создании"
              hint="Сразу включить техрежим для приложения"
              checked={maintenanceEnabled}
              onChange={setMaintenanceEnabled}
            />
            <Toggle
              label="MFA обязательно"
              hint="Флаг в risk policy"
              checked={requireMFA}
              onChange={setRequireMFA}
            />
            <Toggle
              label="Капча на логине"
              hint="Флаг в risk policy"
              checked={forceCaptchaOnLogin}
              onChange={setForceCaptchaOnLogin}
            />
          </div>
        </div>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold text-zinc-800">
              Методы авторизации
            </p>
            <p className="text-xs text-zinc-500">
              Выбрано: {selectedMethodCount} из {AUTH_METHODS.length}
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {AUTH_METHODS.map((m) => (
              <MethodSelector
                key={m.key}
                methodKey={m.key}
                title={m.title}
                subtitle={m.subtitle}
                enabled={Boolean(methodEnabled[m.key])}
                onToggle={() =>
                  setMethodEnabled((prev) => ({
                    ...prev,
                    [m.key]: !prev[m.key],
                  }))
                }
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setMethodEnabled({
                  email_magic_link: true,
                  password: false,
                  oauth_yandex: false,
                  oauth_google: false,
                  oauth_vk: false,
                  telegram_bot: false,
                  passkeys: true,
                  totp: true,
                })
              }
              className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs hover:bg-zinc-50"
            >
              Пресет: безопасный
            </button>
            <button
              type="button"
              onClick={() =>
                setMethodEnabled({
                  email_magic_link: true,
                  password: true,
                  oauth_yandex: true,
                  oauth_google: true,
                  oauth_vk: true,
                  telegram_bot: true,
                  passkeys: false,
                  totp: false,
                })
              }
              className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs hover:bg-zinc-50"
            >
              Пресет: максимум кнопок
            </button>
            <button
              type="button"
              onClick={() => setMethodEnabled(DEFAULT_METHODS)}
              className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs hover:bg-zinc-50"
            >
              Сброс
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Кастомизация кнопок и страницы входа
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-zinc-600">
              Цвет кнопки
              <input
                type="color"
                value={buttonBg}
                onChange={(e) => setButtonBg(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Цвет текста кнопки
              <input
                type="color"
                value={buttonText}
                onChange={(e) => setButtonText(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Фон страницы
              <input
                type="color"
                value={pageBg}
                onChange={(e) => setPageBg(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Фон карточки
              <input
                type="color"
                value={cardBg}
                onChange={(e) => setCardBg(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Цвет границы карточки
              <input
                type="color"
                value={cardBorderColor}
                onChange={(e) => setCardBorderColor(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Цвет бренд-строки (RE-ID X)
              <input
                type="color"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Цвет заголовка
              <input
                type="color"
                value={titleColor}
                onChange={(e) => setTitleColor(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Цвет подзаголовка
              <input
                type="color"
                value={subtitleColor}
                onChange={(e) => setSubtitleColor(e.target.value)}
                className="mt-1 block h-9 w-full rounded border border-zinc-200"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Вариант кнопок
              <select
                value={buttonVariant}
                onChange={(e) =>
                  setButtonVariant(e.target.value as "solid" | "outline" | "soft")
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              >
                <option value="solid">solid</option>
                <option value="outline">outline</option>
                <option value="soft">soft</option>
              </select>
            </label>
            <label className="text-xs text-zinc-600">
              Шрифт
              <select
                value={fontFamily}
                onChange={(e) =>
                  setFontFamily(e.target.value as "system" | "inter" | "mono")
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              >
                <option value="system">system</option>
                <option value="inter">inter/sans</option>
                <option value="mono">mono</option>
              </select>
            </label>
            <label className="text-xs text-zinc-600">
              Выравнивание контента
              <select
                value={contentAlign}
                onChange={(e) => setContentAlign(e.target.value as "left" | "center")}
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              >
                <option value="center">center</option>
                <option value="left">left</option>
              </select>
            </label>
            <label className="text-xs text-zinc-600">
              Радиус: {buttonRadius}px
              <input
                type="range"
                min={4}
                max={24}
                value={buttonRadius}
                onChange={(e) => setButtonRadius(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonRadius, 4, 24),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600">
              Размер текста: {buttonFontSize}px
              <input
                type="range"
                min={12}
                max={20}
                value={buttonFontSize}
                onChange={(e) => setButtonFontSize(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonFontSize, 12, 20),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600">
              Вертикальный padding: {buttonPaddingY}px
              <input
                type="range"
                min={6}
                max={18}
                value={buttonPaddingY}
                onChange={(e) => setButtonPaddingY(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonPaddingY, 6, 18),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600">
              Горизонтальный padding: {buttonPaddingX}px
              <input
                type="range"
                min={8}
                max={26}
                value={buttonPaddingX}
                onChange={(e) => setButtonPaddingX(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonPaddingX, 8, 26),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600 md:col-span-2">
              Тень: {buttonShadow}
              <input
                type="range"
                min={0}
                max={24}
                value={buttonShadow}
                onChange={(e) => setButtonShadow(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonShadow, 0, 24),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600 md:col-span-2">
              Расстояние между кнопками: {buttonGap}px
              <input
                type="range"
                min={4}
                max={20}
                value={buttonGap}
                onChange={(e) => setButtonGap(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(buttonGap, 4, 20),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600 md:col-span-2">
              Радиус карточки: {cardRadius}px
              <input
                type="range"
                min={8}
                max={28}
                value={cardRadius}
                onChange={(e) => setCardRadius(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(cardRadius, 8, 28),
                  } as CSSProperties
                }
              />
            </label>
            <label className="text-xs text-zinc-600 md:col-span-2">
              Тень карточки: {cardShadow}
              <input
                type="range"
                min={0}
                max={36}
                value={cardShadow}
                onChange={(e) => setCardShadow(Number(e.target.value))}
                className="reid-slider mt-2 w-full"
                style={
                  {
                    ["--range-progress" as string]: rangeProgress(cardShadow, 0, 36),
                  } as CSSProperties
                }
              />
            </label>
            <div className="md:col-span-2">
              <Toggle
                label="Покрасить кнопки в цвет сервиса"
                hint="Google/VK/Yandex/Telegram и т.д. получат бренд-цвет"
                checked={serviceColorButtons}
                onChange={setServiceColorButtons}
              />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Embed и безопасность
          </p>
          <label className="text-xs text-zinc-600">
            Разрешенный origin для embed (родительский сайт)
            <input
              value={embedAllowedOrigin}
              onChange={(e) => setEmbedAllowedOrigin(e.target.value)}
              placeholder="https://app.example.com"
              className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
            />
          </label>
          <p className="mt-2 text-xs text-zinc-500">
            Этот origin сохраняется в настройках приложения и используется в примерах
            интеграции embed.
          </p>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Бренд-блок RE-ID X
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-zinc-600">
              Режим
              <select
                value={brandMode}
                onChange={(e) => setBrandMode(e.target.value as "name" | "logo")}
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              >
                <option value="name">Название</option>
                <option value="logo">Логотип (URL)</option>
              </select>
            </label>
            {brandMode === "name" ? (
              <label className="text-xs text-zinc-600">
                Название приложения в блоке RE-ID X
                <input
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Например: CRM Portal"
                  className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
                />
              </label>
            ) : (
              <label className="text-xs text-zinc-600">
                URL логотипа
                <input
                  value={brandLogoUrl}
                  onChange={(e) => setBrandLogoUrl(e.target.value)}
                  placeholder="https://cdn.example.com/logo.svg"
                  className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
                />
              </label>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Кастомизация текстов страницы входа
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-zinc-600">
              Заголовок
              <input
                value={loginTexts.title}
                onChange={(e) =>
                  setLoginTexts((prev) => ({ ...prev, title: e.target.value }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Подзаголовок
              <input
                value={loginTexts.subtitle}
                onChange={(e) =>
                  setLoginTexts((prev) => ({ ...prev, subtitle: e.target.value }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Заголовок блока пароля
              <input
                value={loginTexts.password_section_title}
                onChange={(e) =>
                  setLoginTexts((prev) => ({
                    ...prev,
                    password_section_title: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Текст кнопки пароля
              <input
                value={loginTexts.password_submit}
                onChange={(e) =>
                  setLoginTexts((prev) => ({
                    ...prev,
                    password_submit: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Плейсхолдер email
              <input
                value={loginTexts.email_placeholder}
                onChange={(e) =>
                  setLoginTexts((prev) => ({
                    ...prev,
                    email_placeholder: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600">
              Плейсхолдер password
              <input
                value={loginTexts.password_placeholder}
                onChange={(e) =>
                  setLoginTexts((prev) => ({
                    ...prev,
                    password_placeholder: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
            <label className="text-xs text-zinc-600 md:col-span-2">
              Текст, когда методы не выбраны
              <input
                value={loginTexts.no_methods}
                onChange={(e) =>
                  setLoginTexts((prev) => ({
                    ...prev,
                    no_methods: e.target.value,
                  }))
                }
                className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
              />
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Кастомные подписи кнопок методов
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {AUTH_METHODS.map((m) => (
              <label key={m.key} className="text-xs text-zinc-600">
                {m.title}
                <input
                  value={methodLabels[m.key]}
                  onChange={(e) =>
                    setMethodLabels((prev) => ({ ...prev, [m.key]: e.target.value }))
                  }
                  className="mt-1 block w-full rounded border border-zinc-200 bg-white px-2 py-2 text-sm"
                />
              </label>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-3 lg:fixed lg:bottom-0 lg:right-0 lg:top-0 lg:z-30 lg:w-[400px] lg:rounded-none lg:border-l lg:border-r-0 lg:border-b-0 lg:border-t-0 lg:pt-8 lg:overflow-y-auto">
          <p className="mb-2 text-sm font-semibold text-zinc-800">
            Предпросмотр страницы авторизации
          </p>
          <div
            className="rounded-xl border border-zinc-200 p-4"
            style={{ background: pageBg }}
          >
            <div
              className={`mx-auto max-w-sm border p-4 ${previewFontClass} ${previewAlignClass}`}
              style={{
                background: cardBg,
                borderColor: cardBorderColor,
                borderRadius: `${cardRadius}px`,
                boxShadow: `0 6px ${cardShadow}px rgba(0,0,0,0.12)`,
              }}
            >
              <div
                className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.2em]"
                style={{ color: brandColor }}
              >
                <span>RE-ID</span>
                <span>X</span>
                {brandMode === "logo" && brandLogoUrl.trim() ? (
                  <img
                    src={brandLogoUrl.trim()}
                    alt="Логотип приложения"
                    className="h-6 max-w-[120px] object-contain"
                  />
                ) : (
                  <span>
                    {brandName.trim() || "Название"}
                  </span>
                )}
              </div>
              <h3 className="mt-2 text-center text-lg font-semibold" style={{ color: titleColor }}>
                {loginTexts.title || "Вход в приложение"}
              </h3>
              <p className="mt-2 text-center text-xs" style={{ color: subtitleColor }}>
                {loginTexts.subtitle || "Выберите удобный способ входа"}
              </p>
              <div className="mt-4 space-y-2">
                {previewMethods.length > 0 ? (
                  <>
                    {previewMethods.some((m) => m.key === "password") ? (
                      <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                        <p className="text-center text-xs font-semibold uppercase tracking-wide text-zinc-500">
                          {loginTexts.password_section_title ||
                            "Вход по логину и паролю"}
                        </p>
                        <input
                          readOnly
                          value={loginTexts.email_placeholder || "email"}
                          className="w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-500"
                        />
                        <input
                          readOnly
                          value={loginTexts.password_placeholder || "password"}
                          className="w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-500"
                        />
                        <button
                          type="button"
                          className="w-full border font-semibold"
                          style={{
                            borderRadius: `${buttonRadius}px`,
                            paddingLeft: `${buttonPaddingX}px`,
                            paddingRight: `${buttonPaddingX}px`,
                            paddingTop: `${buttonPaddingY}px`,
                            paddingBottom: `${buttonPaddingY}px`,
                            fontSize: `${buttonFontSize}px`,
                            boxShadow: `0 4px ${buttonShadow}px rgba(0,0,0,0.18)`,
                            ...previewButtonPalette,
                          }}
                        >
                          {loginTexts.password_submit || "Войти по паролю"}
                        </button>
                      </div>
                    ) : null}
                    {previewMethods
                      .filter((m) => m.key !== "password")
                      .map((m) => {
                        const localStyle = serviceColorButtons
                          ? methodButtonStyles(
                              buttonVariant,
                              m.serviceColor,
                              m.serviceTextOnSolid,
                            )
                          : previewButtonPalette;
                        return (
                        <button
                          key={m.key}
                          type="button"
                          className="w-full border font-semibold"
                          style={{
                            borderRadius: `${buttonRadius}px`,
                            marginTop: `${buttonGap}px`,
                            paddingLeft: `${buttonPaddingX}px`,
                            paddingRight: `${buttonPaddingX}px`,
                            paddingTop: `${buttonPaddingY}px`,
                            paddingBottom: `${buttonPaddingY}px`,
                            fontSize: `${buttonFontSize}px`,
                            boxShadow: `0 4px ${buttonShadow}px rgba(0,0,0,0.18)`,
                            ...localStyle,
                          }}
                        >
                          <span className="inline-flex items-center gap-2">
            <span
                              className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] ${iconBadgeClass(
                                m.key,
                              )}`}
                            >
                              {renderMethodIcon(m.key)}
                            </span>
                            <span>{methodLabels[m.key] || m.title}</span>
                          </span>
                        </button>
                        );
                      })}
                  </>
                ) : (
                  <p className="rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-600">
                    {loginTexts.no_methods || "Выберите хотя бы один метод для предпросмотра."}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>

        <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500 lg:mt-2">
          Maintenance HTML
        </label>
        <textarea
          className={`min-h-16 rounded-lg border bg-white px-3 py-2 text-sm outline-none ${
            maintenanceEnabled
              ? "border-zinc-300 focus:border-zinc-500"
              : "border-zinc-200 text-zinc-400"
          }`}
          placeholder="Maintenance HTML (если enabled)"
          value={maintenanceHTML}
          disabled={!maintenanceEnabled}
          onChange={(e) => setMaintenanceHTML(e.target.value)}
        />

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={appSubmitBusy}
            onClick={() => void saveBuilder()}
            className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
          >
            {appSubmitBusy
              ? isEditing
                ? "Сохраняем..."
                : "Создаём..."
              : isEditing
                ? "Сохранить изменения"
                : "Создать приложение"}
          </button>
          <span className="rounded-full bg-zinc-100 px-2 py-1 text-xs font-semibold text-zinc-700">
            Методов: {selectedMethodCount}
          </span>
          {appMessage ? (
            <span className="text-xs text-zinc-600">{appMessage}</span>
          ) : null}
          {builderStatus ? (
            <span className="text-xs text-zinc-500">{builderStatus}</span>
          ) : null}
        </div>
        <details className="rounded-xl border border-zinc-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-700">
            Что отправится в API (автогенерация JSON)
          </summary>
          <pre className="mt-2 overflow-x-auto rounded bg-zinc-50 p-2 text-[11px] text-zinc-700">
            {JSON.stringify(
              {
                login_methods: loginMethodsPayload,
                theme: themePayload,
                risk_policy: riskPolicyPayload,
              },
              null,
              2,
            )}
          </pre>
        </details>
        {lastClientSecret ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            Секрет показан один раз: <span className="font-mono">{lastClientSecret}</span>
          </p>
        ) : null}
        </div>
      </div>
      ) : null}

      {appsSection === "list" && appsPhase === "loading" ? (
        <p className="mt-4 text-sm text-zinc-600">Загрузка приложений...</p>
      ) : null}
      {createdGuide ? (
        <section className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Что делать дальше</h2>
              <p className="mt-1 text-sm text-emerald-900/90">
                Сервис <span className="font-semibold">{createdGuide.name}</span> создан. Ниже
                минимальные шаги для подключения авторизации.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedGuide(null)}
              className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Закрыть
            </button>
          </div>

          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
            <li>Скопируйте `client_id` и `client_secret` в настройки вашего приложения.</li>
            <li>Убедитесь, что callback URL в приложении точно совпадает с Redirect URI.</li>
            <li>При выходе пользователя используйте Post-logout URI (если нужен редирект).</li>
            <li>Проверьте вход в браузере: клик по кнопке входа и возврат на callback.</li>
          </ol>

          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-emerald-200 bg-white p-2 text-xs">
              <p className="font-semibold text-emerald-900">client_id</p>
              <p className="mt-1 break-all font-mono">{createdGuide.clientId || "—"}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-2 text-xs">
              <p className="font-semibold text-emerald-900">client_secret</p>
              <p className="mt-1 break-all font-mono">{createdGuide.clientSecret || "—"}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-2 text-xs">
              <p className="font-semibold text-emerald-900">redirect_uri</p>
              <p className="mt-1 break-all font-mono">{createdGuide.redirectUri || "—"}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-2 text-xs">
              <p className="font-semibold text-emerald-900">post_logout_redirect_uri</p>
              <p className="mt-1 break-all font-mono">
                {createdGuide.postLogoutRedirectUri || "—"}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-white p-2 text-xs md:col-span-2">
              <p className="font-semibold text-emerald-900">embed_allowed_origin</p>
              <p className="mt-1 break-all font-mono">
                {createdGuide.embedAllowedOrigin || "https://your-site.example"}
              </p>
            </div>
          </div>

          <details className="mt-3 rounded-lg border border-emerald-200 bg-white p-2">
            <summary className="cursor-pointer text-sm font-semibold text-emerald-900">
              Шаблон URL авторизации · создайте state, nonce и PKCE на сервере
            </summary>
            <pre className="mt-2 overflow-x-auto rounded bg-emerald-50 p-2 text-[11px] text-emerald-950">
{`GET ${appOrigin}/oauth/authorize?response_type=code&client_id=${encodeURIComponent(
                createdGuide.clientId || "YOUR_CLIENT_ID",
              )}&redirect_uri=${encodeURIComponent(
                createdGuide.redirectUri || "https://app.example.com/callback",
              )}&scope=openid+profile+email&state=STATE&nonce=NONCE&code_challenge_method=S256&code_challenge=CHALLENGE`}
            </pre>
          </details>
          <details className="mt-3 rounded-lg border border-emerald-200 bg-white p-2">
            <summary className="cursor-pointer text-sm font-semibold text-emerald-900">
              Пример embed URL (с origin из настроек приложения)
            </summary>
            <pre className="mt-2 overflow-x-auto rounded bg-emerald-50 p-2 text-[11px] text-emerald-950">
{`${appOrigin}/embed/login?mode=password&app_id=${encodeURIComponent(
                createdGuide.id || "APP_ID",
              )}&parent_origin=${encodeURIComponent(
                createdGuide.embedAllowedOrigin || "https://your-site.example",
              )}&service_token=st1....`}
            </pre>
          </details>
        </section>
      ) : null}
      {appsSection === "list" && appsPhase === "error" ? (
        <p className="mt-4 text-sm text-amber-800">
          Не удалось загрузить список приложений.
        </p>
      ) : null}
      {appsSection === "list" && appsPhase === "ready" && apps.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-600">Пока приложений нет.</p>
      ) : null}
      {appsSection === "list" && appsPhase === "ready" && apps.length > 0 ? (
        <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200">
          <table className="w-full min-w-4xl text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 py-2.5">Название</th>
                <th className="px-3 py-2.5">Client ID</th>
                <th className="px-3 py-2.5">Redirect URIs</th>
                <th className="px-3 py-2.5">Logout URIs</th>
                <th className="px-3 py-2.5">Flags</th>
                <th className="px-3 py-2.5">Настройки</th>
                <th className="px-3 py-2.5">Maintenance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {apps.map((a) => (
                <tr key={a.id} className="bg-white align-top">
                  <td className="px-3 py-2.5 font-medium">{a.name}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">
                    {a.client_id}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-zinc-700">
                    {a.redirect_uris.length > 0 ? a.redirect_uris.join(", ") : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-zinc-700">
                    {a.post_logout_redirect_uris.length > 0
                      ? a.post_logout_redirect_uris.join(", ")
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-zinc-700">
                    <div>adminOnly={String(a.admins_only_login)}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {getActiveMethods(a.login_methods).slice(0, 3).map((m) => (
                        <span
                          key={m}
                          className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] text-zinc-700"
                        >
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded text-[9px] text-zinc-700 ${iconBadgeClass(
                              methodByLabel(m)?.key ?? "email_magic_link",
                            )}`}
                          >
                            {renderMethodIcon(methodByLabel(m)?.key ?? "email_magic_link")}
                          </span>
                          {m}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => openEditorForApp(a)}
                      className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-zinc-50"
                    >
                      Настроить
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        void setMaintenance(
                          a.id,
                          !a.maintenance_mode,
                          a.maintenance_html || maintenanceHTML,
                        )
                      }
                      className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-zinc-50"
                    >
                      {a.maintenance_mode ? "Выключить" : "Включить"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </AdminShell>
  );
}
