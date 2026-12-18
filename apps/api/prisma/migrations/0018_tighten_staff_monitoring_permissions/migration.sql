-- Remove team HR / staff attendance / live GPS tracking / staff monitoring permissions
-- from non-Owner SALES_MANAGER roles so employees never see staff tracking panels.
DELETE FROM "role_permissions" rp
USING "roles" r, "permissions" p
WHERE rp."role_id" = r."id"
  AND rp."permission_id" = p."id"
  AND r."code" = 'SALES_MANAGER'
  AND p."code" IN (
    'staff:view',
    'attendance:view_all',
    'attendance:correct',
    'location:view_team',
    'visits:view_all',
    'reports:staff'
  );

-- Ensure SALES_MANAGER retains own field visit check-in and shift GPS consent sharing.
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."code" IN ('visits:self', 'location:share_self')
WHERE r."code" = 'SALES_MANAGER'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
