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
  const [role, setRole] = useState<RoleCode>("ADMIN_OWNER");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);
  const [activeDeliveryVehicleId, setActiveDeliveryVehicleId] = useState(defaultDeliveryVehicleId);
  const [deliveryVehicles, setDeliveryVehicles] = useState<DeliveryVehicle[]>(defaultVehicles);

  useEffect(() => {
    try {
      const savedVehicles = window.localStorage?.getItem(storageKeys.deliveryVehicles);
      const parsedVehicles = savedVehicles ? (JSON.parse(savedVehicles) as DeliveryVehicle[]) : null;
      const usableVehicles = parsedVehicles?.length ? parsedVehicles : defaultVehicles;
      setDeliveryVehicles(usableVehicles);

      const savedRole = window.localStorage?.getItem(storageKeys.role) as RoleCode | null;
      if (isRoleCode(savedRole)) setRole(savedRole);
      const savedVehicle = window.localStorage?.getItem(storageKeys.deliveryVehicle);
      if (savedVehicle && usableVehicles.some((vehicle) => vehicle.id === savedVehicle)) {
        setActiveDeliveryVehicleId(savedVehicle);
      }
      const savedSession = window.localStorage?.getItem(storageKeys.authSession);
      if (savedSession) {
        const parsedSession = JSON.parse(savedSession) as AuthSession;
        setSession(parsedSession);
        setRole(parsedSession.role);
        if (parsedSession.deliveryVehicleId && usableVehicles.some((vehicle) => vehicle.id === parsedSession.deliveryVehicleId)) {
          setActiveDeliveryVehicleId(parsedSession.deliveryVehicleId);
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
      deliveryVehicles.map((vehicle, index) => ({
        username: `${process.env.NEXT_PUBLIC_DELIVERY_USERNAME_PREFIX ?? "delivery"}${String(index + 1).padStart(3, "0")}`,
        password: `${process.env.NEXT_PUBLIC_DELIVERY_PASSWORD_PREFIX ?? "delivery"}${String(index + 1).padStart(3, "0")}`,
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
        displayName: "Owner",
        role: "ADMIN_OWNER"
      });
      return { ok: true };
    }

    const deliveryCredential = deliveryCredentials.find((credential) => credential.username === username && credential.password === password);
    if (deliveryCredential) {
      persistSession({
        username,
        displayName: deliveryCredential.vehicle.driverName || deliveryCredential.vehicle.number,
        role: "SALES_DELIVERY",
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
    if (session && session.role !== "ADMIN_OWNER") return;
    setRole(nextRole);
    writeLocalStore(storageKeys.role, nextRole);
  }

  function changeDeliveryVehicle(vehicleId: string) {
    if (session?.role === "SALES_DELIVERY" && session.deliveryVehicleId !== vehicleId) return;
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
      driverPhone: ""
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
