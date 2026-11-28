-- Dashboard browser authentication is now fully local. External login attempts are obsolete.
DROP TABLE IF EXISTS "DashboardLoginAttempt";
