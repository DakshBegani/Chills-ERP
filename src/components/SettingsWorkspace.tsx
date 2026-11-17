"use client";

import { useRouter } from "next/navigation";
import { useActiveRole } from "@/components/AppProviders";
import { LanguageSetting } from "@/components/LanguageSetting";
import { StaffAccountsWorkspace } from "@/components/StaffAccountsWorkspace";
import { roleLabels } from "@/lib/access-control";
import { copy } from "@/lib/content";

export function SettingsWorkspace() {
  const router = useRouter();
  const { role, session, labels, deliveryVehicles, activeDeliveryVehicleId, addDeliveryVehicle, updateDeliveryVehicle, logout } = useActiveRole();
  const isOwner = role === "ADMIN";
  // Field staff reach this screen for two things only: the language switch and
  // signing out. Vehicles and staff accounts stay with the owner.
  const isFieldProfile = role === "MARKETING" || role === "DELIVERY";
  const myVehicle = deliveryVehicles.find((vehicle) => vehicle.id === activeDeliveryVehicleId);

  if (isFieldProfile) {
    return (
      <>
        <header className="page-header page-header-compact">
          <div>
            <h1>{labels.settingsTitle}</h1>
          </div>
        </header>

        <section className="settings-layout">
          <LanguageSetting />

          <div className="panel">
            <div className="section-toolbar">
              <h2>{labels.myAccount}</h2>
            </div>
            <dl className="settings-account">
              <div><dt>{labels.signedInAs}</dt><dd>{session?.displayName ?? "—"}</dd></div>
              <div><dt>{labels.roleLabel}</dt><dd>{roleLabels[role]}</dd></div>
              {myVehicle ? <div><dt>{labels.vehicleLabel}</dt><dd>{myVehicle.number}</dd></div> : null}
            </dl>
            <button
              type="button"
              className="button secondary full-width"
              onClick={() => void logout().then(() => router.replace("/login"))}
            >
              {labels.signOut}
            </button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.settings.eyebrow}</p>
          <h1>{copy.settings.title}</h1>
        </div>
      </header>

      <section className="settings-layout">
        <LanguageSetting />

        <div className="panel">
          <h2>{copy.settings.vehicleManager}</h2>
          <div className="vehicle-editor-list">
            {deliveryVehicles.map((vehicle) => (
              <article className="vehicle-editor-card" key={vehicle.id}>
                <div className="vehicle-editor-title">
                  <span>{vehicle.number}</span>
                  <strong>{vehicle.driverName || vehicle.number}</strong>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <label>{copy.settings.vehicleName}</label>
                    <input
                      value={vehicle.number}
                      disabled={!isOwner}
                      onChange={(event) => updateDeliveryVehicle(vehicle.id, { number: event.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>{copy.settings.driverName}</label>
                    <input
                      value={vehicle.driverName}
                      disabled={!isOwner}
                      onChange={(event) => updateDeliveryVehicle(vehicle.id, { driverName: event.target.value })}
                    />
                  </div>
                  <div className="field span-2">
                    <label>{copy.settings.driverPhone}</label>
                    <input
                      value={vehicle.driverPhone}
                      disabled={!isOwner}
                      onChange={(event) => updateDeliveryVehicle(vehicle.id, { driverPhone: event.target.value })}
                    />
                  </div>
                </div>
              </article>
            ))}
          </div>
          <button className="button secondary" onClick={addDeliveryVehicle} disabled={!isOwner}>
            {copy.settings.addVehicle}
          </button>
        </div>

        {isOwner ? <StaffAccountsWorkspace /> : null}
      </section>
    </>
  );
}
