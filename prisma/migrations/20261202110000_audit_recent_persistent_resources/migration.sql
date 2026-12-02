-- Extend immutable mutation evidence to persistent resources added after the original audit trigger rollout.
-- The shared trigger records resource identity and changed field names only; it never stores row values.
CREATE TRIGGER "dashboard_mutation_evidence"
AFTER INSERT OR UPDATE OR DELETE ON "DashboardBillingDiscount"
FOR EACH ROW EXECUTE FUNCTION dashboard_record_mutation();

CREATE TRIGGER "dashboard_mutation_evidence"
AFTER INSERT OR UPDATE OR DELETE ON "DashboardCredentialToken"
FOR EACH ROW EXECUTE FUNCTION dashboard_record_mutation();

CREATE TRIGGER "dashboard_mutation_evidence"
AFTER INSERT OR UPDATE OR DELETE ON "DashboardDesktopLicense"
FOR EACH ROW EXECUTE FUNCTION dashboard_record_mutation();

CREATE TRIGGER "dashboard_mutation_evidence"
AFTER INSERT OR UPDATE OR DELETE ON "DashboardDesktopLicenseNotification"
FOR EACH ROW EXECUTE FUNCTION dashboard_record_mutation();
