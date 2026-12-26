-- Populate app roles for existing and newly created organizations.
INSERT INTO application_memberships(user_id,application_id,app_role)
 SELECT u.id,a.id,'admin' FROM users u JOIN applications a ON a.org_id=u.org_id
 WHERE u.account_role IN ('owner','admin') ON CONFLICT DO NOTHING;
CREATE FUNCTION reid_app_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO application_memberships(user_id,application_id,app_role)
 SELECT id,NEW.id,'admin' FROM users WHERE org_id=NEW.org_id AND account_role IN ('owner','admin');
 RETURN NEW;
END $$;
CREATE TRIGGER reid_app_owner AFTER INSERT ON applications FOR EACH ROW EXECUTE FUNCTION reid_app_owner();
