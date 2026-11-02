"use client";

import { useActiveRole } from "@/components/AppProviders";
import { StaffAccountsWorkspace } from "@/components/StaffAccountsWorkspace";
import { copy } from "@/lib/content";

export function SettingsWorkspace() {
  const { role, deliveryVehicles, addDeliveryVehicle, updateDeliveryVehicle } = useActiveRole();
  const isOwner = role === "ADMIN";

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">{copy.settings.eyebrow}</p>
          <h1>{copy.settings.title}</h1>
        </div>
      </header>

      <section className="settings-layout">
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
