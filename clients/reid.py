"""Server-side OAuth 2 client. Persist the transaction in the server session."""
import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

ISSUER = "https://id-re.ru"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class ReID:
    def __init__(self, client_id, secret, redirect_uri):
        self.client_id = client_id
        self.secret = secret
        self.redirect_uri = redirect_uri

    def begin(self):
        state = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(32)
        digest = hashlib.sha256(verifier.encode()).digest()
        params = dict(client_id=self.client_id, redirect_uri=self.redirect_uri,
                      response_type="code", scope="openid email profile", state=state,
                      code_challenge_method="S256",
                      code_challenge=base64.urlsafe_b64encode(digest).decode().rstrip("="))
        return ISSUER + "/oauth/authorize?" + urlencode(params), dict(
            state=state, verifier=verifier, expires=time.time()+600)

    def finish(self, query, transaction):
        state = transaction.pop("state", None)
        if not (state and query.get("state") == state and query.get("iss") == ISSUER
                and query.get("code") and transaction["expires"] > time.time()):
            raise ValueError("Invalid callback")
        data = urlencode(dict(client_id=self.client_id, client_secret=self.secret,
                              redirect_uri=self.redirect_uri, grant_type="authorization_code",
                              code=query["code"], code_verifier=transaction["verifier"])).encode()
        client = build_opener(NoRedirect)
        with client.open(ISSUER + "/oauth/token", data, timeout=10) as res:
            token = json.load(res)["access_token"]
        req = Request(ISSUER + "/userinfo", headers={"Authorization": "Bearer " + token})
        with client.open(req, timeout=10) as res:
            profile = json.load(res)
        if not profile.get("sub"):
            raise ValueError("Missing subject")
        return dict(profile, iss=ISSUER)
