export type OrgOpt = {
  org_id: string;
  org_slug: string;
  org_name: string;
  current?: boolean;
};

export type MeResponse = {
  ok?: boolean;
  email?: string;
  org_slug?: string;
  org_name?: string;
  org_id?: string;
  account_role?: string;
  organizations?: OrgOpt[];
  error?: string;
};

export type OrgMemberRow = {
  user_id: string;
  email: string;
  email_verified: boolean;
  account_role: string;
  created_at: string;
};

export type MembersResponse = {
  ok?: boolean;
  members?: OrgMemberRow[];
  error?: string;
};

export type AppRow = {
  id: string;
  name: string;
  client_id: string;
  redirect_uris: string[];
  post_logout_redirect_uris: string[];
  maintenance_mode: boolean;
  maintenance_html: string;
  admins_only_login: boolean;
  login_methods: Record<string, unknown>;
  theme: Record<string, unknown>;
  risk_policy: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type AppsResponse = {
  ok?: boolean;
  applications?: AppRow[];
  id?: string;
  name?: string;
  client_id?: string;
  redirect_uris?: string[];
  post_logout_redirect_uris?: string[];
  client_secret?: string;
  error?: string;
};
