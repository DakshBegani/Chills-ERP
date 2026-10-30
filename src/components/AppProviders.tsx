"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { isRoleCode, RoleCode, permissionsFor } from "@/lib/access-control";
import { DeliveryVehicle, storageKeys, writeLocalStore } from "@/lib/local-erp";
import { defaultDeliveryVehicleId, defaultVehicles } from "@/lib/operations";
import { ErpStoreProvider } from "@/components/ErpStoreProvider";

type AuthSession = {
  username: string;
  displayName: string;
  role: RoleCode;
  deliveryVehicleId?: string;
};

type ActiveRoleContextValue = {
  role: RoleCode;
  permissions: ReturnType<typeof permissionsFor>;
  session: AuthSession | null;
  isAuthLoaded: boolean;
  login: (username: string, password: string) => { ok: boolean; message?: string };
  logout: () => void;
  activeDeliveryVehicleId: string;
  deliveryVehicles: DeliveryVehicle[];
  changeRole: (role: RoleCode) => void;
  changeDeliveryVehicle: (vehicleId: string) => void;
  addDeliveryVehicle: () => void;
  updateDeliveryVehicle: (vehicleId: string, patch: Partial<DeliveryVehicle>) => void;
};

const ActiveRoleContext = createContext<ActiveRoleContextValue | null>(null);

export function useActiveRole() {
  const context = useContext(ActiveRoleContext);
  if (!context) {
    throw new Error("useActiveRole must be used inside AppProviders");
  }

  return context;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [role, setRole] = useState<RoleCode>("ADMIN");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);
  const [activeDeliveryVehicleId, setActiveDeliveryVehicleId] = useState(defaultDeliveryVehicleId);
  const [deliveryVehicles, setDeliveryVehicles] = useState<DeliveryVehicle[]>(defaultVehicles);

  useEffect(() => {
    try {
      const savedVehicles = window.localStorage?.getItem(storageKeys.deliveryVehicles);
      const parsedVehicles = savedVehicles ? (JSON.parse(savedVehicles) as DeliveryVehicle[]) : [];
      const savedById = new Map(parsedVehicles.map((vehicle) => [vehicle.id, vehicle]));
      const defaultIds = new Set(defaultVehicles.map((vehicle) => vehicle.id));
      const usableVehicles = [
        ...defaultVehicles.map((vehicle) => ({ ...vehicle, ...savedById.get(vehicle.id), kind: vehicle.kind })),
        ...parsedVehicles
          .filter((vehicle) => !defaultIds.has(vehicle.id))
          .map((vehicle) => ({ ...vehicle, kind: vehicle.kind ?? (vehicle.id.startsWith("marketing") ? "MARKETING" : "DELIVERY") }))
      ];
      setDeliveryVehicles(usableVehicles);

      const savedRoleValue = window.localStorage?.getItem(storageKeys.role);
      const migratedRole = savedRoleValue === "ADMIN_OWNER" ? "ADMIN" : savedRoleValue === "SALES_DELIVERY" ? "DELIVERY" : savedRoleValue;
      if (isRoleCode(migratedRole)) setRole(migratedRole);
      const savedVehicle = window.localStorage?.getItem(storageKeys.deliveryVehicle);
      if (savedVehicle && usableVehicles.some((vehicle) => vehicle.id === savedVehicle)) {
        setActiveDeliveryVehicleId(savedVehicle);
      }
      const savedSession = window.localStorage?.getItem(storageKeys.authSession);
      if (savedSession) {
        const parsedSession = JSON.parse(savedSession) as Omit<AuthSession, "role"> & { role: RoleCode | "ADMIN_OWNER" | "SALES_DELIVERY" };
        const migratedSessionRole: RoleCode = parsedSession.role === "ADMIN_OWNER" ? "ADMIN" : parsedSession.role === "SALES_DELIVERY" ? "DELIVERY" : parsedSession.role;
        if (!isRoleCode(migratedSessionRole)) throw new Error("Unsupported saved role");
        const migratedSession: AuthSession = { ...parsedSession, role: migratedSessionRole };
        setSession(migratedSession);
        setRole(migratedSession.role);
        if (migratedSession.deliveryVehicleId && usableVehicles.some((vehicle) => vehicle.id === migratedSession.deliveryVehicleId)) {
          setActiveDeliveryVehicleId(migratedSession.deliveryVehicleId);
        }
      }
    } catch {
      // Storage is optional in local mode.
    } finally {
      setIsAuthLoaded(true);
    }
  }, []);

  const deliveryCredentials = useMemo(
    () =>
      deliveryVehicles.filter((vehicle) => vehicle.kind !== "MARKETING").map((vehicle, index) => ({
        username: `${process.env.NEXT_PUBLIC_DELIVERY_USERNAME_PREFIX ?? "delivery"}${String(index + 1).padStart(3, "0")}`,
        password: `${process.env.NEXT_PUBLIC_DELIVERY_PASSWORD_PREFIX ?? "delivery"}${String(index + 1).padStart(3, "0")}`,
        vehicle
      })),
    [deliveryVehicles]
  );

  const marketingCredentials = useMemo(
    () =>
      deliveryVehicles.filter((vehicle) => vehicle.kind === "MARKETING").map((vehicle, index) => ({
        username: `${process.env.NEXT_PUBLIC_MARKETING_USERNAME_PREFIX ?? "marketing"}${String(index + 1).padStart(3, "0")}`,
        password: `${process.env.NEXT_PUBLIC_MARKETING_PASSWORD_PREFIX ?? "marketing"}${String(index + 1).padStart(3, "0")}`,
        vehicle
      })),
    [deliveryVehicles]
  );

  function persistSession(nextSession: AuthSession | null) {
    setSession(nextSession);
    if (nextSession) {
      writeLocalStore(storageKeys.authSession, nextSession);
      setRole(nextSession.role);
      writeLocalStore(storageKeys.role, nextSession.role);
      if (nextSession.deliveryVehicleId) {
        setActiveDeliveryVehicleId(nextSession.deliveryVehicleId);
        writeLocalStore(storageKeys.deliveryVehicle, nextSession.deliveryVehicleId);
      }
      return;
    }
    try {
      window.localStorage?.removeItem(storageKeys.authSession);
      document.cookie = `${storageKeys.authSession}=; path=/; max-age=0; SameSite=Lax`;
    } catch {
      // Storage cleanup is optional in local mode.
    }
  }

  function login(usernameInput: string, passwordInput: string) {
    const username = usernameInput.trim().toLowerCase();
    const password = passwordInput.trim();

    const ownerUsername = (process.env.NEXT_PUBLIC_OWNER_USERNAME ?? "chillsicecream").trim().toLowerCase();
    const ownerAccessKey = process.env.NEXT_PUBLIC_OWNER_ACCESS_KEY ?? "chills1978";
    if (username === ownerUsername && password === ownerAccessKey) {
      persistSession({
        username,
        displayName: "Admin",
        role: "ADMIN"
      });
      return { ok: true };
    }

    const backOfficeUsername = (process.env.NEXT_PUBLIC_BACK_OFFICE_USERNAME ?? "backoffice001").trim().toLowerCase();
    const backOfficePassword = process.env.NEXT_PUBLIC_BACK_OFFICE_PASSWORD ?? "backoffice001";
    if (username === backOfficeUsername && password === backOfficePassword) {
      persistSession({ username, displayName: "Back Office", role: "BACK_OFFICE" });
      return { ok: true };
    }

    const marketingCredential = marketingCredentials.find((credential) => credential.username === username && credential.password === password);
    if (marketingCredential) {
      persistSession({
        username,
        displayName: marketingCredential.vehicle.driverName || marketingCredential.vehicle.number,
        role: "MARKETING",
        deliveryVehicleId: marketingCredential.vehicle.id
      });
      return { ok: true };
    }

    const deliveryCredential = deliveryCredentials.find((credential) => credential.username === username && credential.password === password);
    if (deliveryCredential) {
      persistSession({
        username,
        displayName: deliveryCredential.vehicle.driverName || deliveryCredential.vehicle.number,
        role: "DELIVERY",
        deliveryVehicleId: deliveryCredential.vehicle.id
      });
      return { ok: true };
    }

    return { ok: false, message: "Invalid username or password." };
  }

  function logout() {
    persistSession(null);
  }

  function changeRole(nextRole: RoleCode) {
    if (session && session.role !== "ADMIN") return;
    setRole(nextRole);
    writeLocalStore(storageKeys.role, nextRole);
  }

  function changeDeliveryVehicle(vehicleId: string) {
    if ((session?.role === "DELIVERY" || session?.role === "MARKETING") && session.deliveryVehicleId !== vehicleId) return;
    setActiveDeliveryVehicleId(vehicleId);
    writeLocalStore(storageKeys.deliveryVehicle, vehicleId);
  }

  function persistVehicles(nextVehicles: DeliveryVehicle[]) {
    setDeliveryVehicles(nextVehicles);
    writeLocalStore(storageKeys.deliveryVehicles, nextVehicles);
    if (!nextVehicles.some((vehicle) => vehicle.id === activeDeliveryVehicleId)) {
      changeDeliveryVehicle(nextVehicles[0]?.id ?? defaultDeliveryVehicleId);
    }
  }

  function addDeliveryVehicle() {
    const nextNumber = deliveryVehicles.length + 1;
    const nextVehicle: DeliveryVehicle = {
      id: `delivery-${Date.now()}`,
      number: `Delivery ${nextNumber}`,
      driverName: `Delivery ${nextNumber}`,
      driverPhone: "",
      kind: "DELIVERY"
    };
    persistVehicles([...deliveryVehicles, nextVehicle]);
  }

  function updateDeliveryVehicle(vehicleId: string, patch: Partial<DeliveryVehicle>) {
    persistVehicles(deliveryVehicles.map((vehicle) => (vehicle.id === vehicleId ? { ...vehicle, ...patch } : vehicle)));
  }

  return (
    <ActiveRoleContext.Provider
      value={{
        role,
        permissions: permissionsFor(role),
        session,
        isAuthLoaded,
        login,
        logout,
        activeDeliveryVehicleId,
        deliveryVehicles,
        changeRole,
        changeDeliveryVehicle,
        addDeliveryVehicle,
        updateDeliveryVehicle
      }}
    >
      <ErpStoreProvider>{children}</ErpStoreProvider>
    </ActiveRoleContext.Provider>
  );
}
