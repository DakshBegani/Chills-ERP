-- Who rode along today. Chosen when the day is started and mirrored to the
-- factory's tbl_vehicle_running_details.helper_name.

-- AlterTable
ALTER TABLE "daily_vehicle_reports" ADD COLUMN "helperName" TEXT;
