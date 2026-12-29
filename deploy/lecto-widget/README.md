# Folio embedded ReID login

The Folio iframe serves from ReID, with a first-party popup on explicit user action. The popup reads the existing OAuth chooser using the ReID session cookies, shows the application-eligible saved accounts in both contexts, and submits the actual selected session to the existing authorization endpoint. Folio receives only the ordinary OAuth callback; the account list and credentials remain within ReID. A fresh password or magic-link login explicitly starts a new login even if another account is already active. The popup is necessary when third-party cookies are blocked.

Deploy the static files with `sudo python3 install.py` on the existing ReID host. The installer preserves the rest of the HTTPS vhost, writes a backup, and rolls back if nginx validation/reload fails.

Browser smoke tests use synthetic requests and no actual accounts: `PLAYWRIGHT_MODULE=/absolute/path/to/playwright node test.cjs`. Chrome is used by default. The fixture checks the inline and popup account chooser, empty state, password and magic-link paths.
