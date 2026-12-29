-- Prevent queued deployment outcome notifications for disabled or deleted identities.
CREATE OR REPLACE FUNCTION cloudscale_enqueue_deployment_notice() RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('RUNNING', 'FAILED') AND OLD.status <> NEW.status THEN
        INSERT INTO "NotificationDelivery" ("id", "userId", "deploymentId", "projectName", "outcome")
        SELECT NEW.id || ':' || NEW.status::text, p."userId", NEW.id, p.name, NEW.status::text
        FROM "Project" p JOIN "User" u ON u.id = p."userId"
        WHERE p.id = NEW."projectId"
          AND u."deploymentNotifications" = true
          AND u."emailVerified" IS NOT NULL
          AND u."identityDisabledAt" IS NULL
        ON CONFLICT ("deploymentId", "outcome") DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
