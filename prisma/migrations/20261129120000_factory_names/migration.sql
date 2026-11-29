-- Names follow the factory's masters, letter for letter (2026-11-29):
--   carts   = tbl_vehiclemaster.cowaccountname, drivers = vehicleowner
--   sales   = tbl_employee_master.employee_name (Emp003..Emp006)
-- Internal ids (delivery-1, marketing-4, ...) are unchanged.

UPDATE "vehicles" SET "vehicleNumber" = 'CoWFiroz',      "driverName" = 'Firoz Ahmed'         WHERE "vehicleNumber" = 'CowFiroz';
UPDATE "vehicles" SET "vehicleNumber" = 'CoWUmesh',      "driverName" = 'Umesh Banjare'       WHERE "vehicleNumber" = 'CowUmesh';
UPDATE "vehicles" SET "driverName" = 'Dharmendra Markande'                                     WHERE "vehicleNumber" = 'CoWDharmendra';

UPDATE "staff_accounts" SET "displayName" = 'Firoz Ahmed'         WHERE "username" = 'firoz';
UPDATE "staff_accounts" SET "displayName" = 'Umesh Banjare'       WHERE "username" = 'umesh';
UPDATE "staff_accounts" SET "displayName" = 'Dharmendra Markande' WHERE "username" = 'dharmendra';

-- Pankaj Kumar (Emp006) takes over the retired fourth marketing profile.
-- Password Chill@2026, same as the rest of the field team.
UPDATE "staff_accounts"
SET "username" = 'pankaj', "displayName" = 'Pankaj Kumar', "isActive" = true,
    "passwordHash" = '$2b$12$HXCQplcMe6NmZngb7s4vBObpej6otKe0tx9atyoexwzRKx9ZZHXe6',
    "mustChangePassword" = false, "failedLoginCount" = 0, "lockedUntil" = NULL
WHERE "username" = 'marketing004'
  AND NOT EXISTS (SELECT 1 FROM "staff_accounts" WHERE "username" = 'pankaj');
