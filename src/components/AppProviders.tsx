"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { isRoleCode, RoleCode, permissionsFor } from "@/lib/access-control";
import { Labels, Language, labelsFor, languageStorageKey } from "@/lib/labels";
import { DeliveryVehicle, storageKeys, writeLocalStore } from "@/lib/local-erp";
import { defaultDeliveryVehicleId, defaultVehicles } from "@/lib/operations";
import { ErpStoreProvider } from "@/components/ErpStoreProvider";

type AuthSession = {
  username: string;
  displayName: string;
  role: RoleCode;
  deliveryVehicleId?: string;
  mustChangePassword?: boolean;
};

type LoginResult = { ok: boolean; message?: string; role?: RoleCode };

type ActiveRoleContextValue = {
  role: RoleCode;
  permissions: ReturnType<typeof permissionsFor>;
  session: AuthSession | null;
  isAuthLoaded: boolean;
  login: (username: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  activeDeliveryVehicleId: string;
  deliveryVehicles: DeliveryVehicle[];
  changeRole: (role: RoleCode) => void;
  changeDeliveryVehicle: (vehicleId: string) => void;
  addDeliveryVehicle: () => void;
  updateDeliveryVehicle: (vehicleId: string, patch: Partial<DeliveryVehicle>) => void;
  language: Language;
  labels: Labels;
  changeLanguage: (language: Language) => void;
};

const ActiveRoleContext = createContext<ActiveRoleContextValue | null>(null);

export function useActiveRole() {
  const context = useContext(ActiveRoleContext);
  if (!context) {
    throw new Error("useActiveRole must be used inside AppProviders");
  }

  return context;
}

type SessionPayload = {
  session: {
    username: string;
    displayName: string;
    role: string;
    vehicleId: string | null;
    mustChangePassword: boolean;
  } | null;
};

function toAuthSession(payload: SessionPayload["session"]): AuthSession | null {
  if (!payload || !isRoleCode(payload.role)) return null;
  return {
    username: payload.username,
    displayName: payload.displayName,
    role: payload.role,
    deliveryVehicleId: payload.vehicleId ?? undefined,
    mustChangePassword: payload.mustChangePassword
  };
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  // Admins can preview the app as another role. This is a view preference only;
  // every server route re-derives the real role from the session cookie.
  const [rolePreview, setRolePreview] = useState<RoleCode | null>(null);
  const [isAuthLoaded, setIsAuthLoaded] = useState(false);
  const [activeDeliveryVehicleId, setActiveDeliveryVehicleId] = useState(defaultDeliveryVehicleId);
  const [deliveryVehicles, setDeliveryVehicles] = useState<DeliveryVehicle[]>(defaultVehicles);
  /*
    Language is a per-device preference. Until someone picks one it follows the
    role: field staff read Hindi, the owner and back office English. Rendering
    starts on English so the server and the first client paint agree — the
    saved choice is applied in the effect below.
  */
  const [language, setLanguage] = useState<Language>("en");
  const [hasChosenLanguage, setHasChosenLanguage] = useState(false);

  const role: RoleCode = session?.role === "ADMIN" && rolePreview ? rolePreview : session?.role ?? "MARKETING";

  const applySession = useCallback((next: AuthSession | null) => {
    setSession(next);
    if (next?.role !== "ADMIN") setRolePreview(null);
    if (next?.deliveryVehicleId) {
      setActiveDeliveryVehicleId(next.deliveryVehicleId);
      writeLocalStore(storageKeys.deliveryVehicle, next.deliveryVehicleId);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        applySession(null);
        return;
      }
      const payload = (await response.json()) as { data?: SessionPayload };
      applySession(toAuthSession(payload.data?.session ?? null));
    } catch {
      applySession(null);
    }
  }, [applySession]);

  // Vehicle list and the admin's role preview are local UI state; the session is not.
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

      const savedVehicle = window.localStorage?.getItem(storageKeys.deliveryVehicle);
      if (savedVehicle && usableVehicles.some((vehicle) => vehicle.id === savedVehicle)) {
        setActiveDeliveryVehicleId(savedVehicle);
      }
    } catch {
      // Browser storage is optional.
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage?.getItem(languageStorageKey);
      if (saved === "hi" || saved === "en") {
        setLanguage(saved);
        setHasChosenLanguage(true);
      }
    } catch {
      // Browser storage is optional.
    }
  }, []);

  // No explicit choice yet: follow whoever signed in.
  useEffect(() => {
    if (hasChosenLanguage || !session) return;
    setLanguage(session.role === "MARKETING" || session.role === "DELIVERY" ? "hi" : "en");
  }, [hasChosenLanguage, session]);

  const changeLanguage = useCallback((next: Language) => {
    setLanguage(next);
    setHasChosenLanguage(true);
    try {
      window.localStorage?.setItem(languageStorageKey, next);
    } catch {
      // Preference simply will not survive a reinstall.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void refreshSession().finally(() => {
      if (!cancelled) setIsAuthLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshSession]);

  const login = useCallback(
    async (usernameInput: string, passwordInput: string): Promise<LoginResult> => {
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: usernameInput.trim(), password: passwordInput })
        });

        const payload = (await response.json().catch(() => ({}))) as {
          data?: SessionPayload["session"];
          message?: string;
        };

        if (!response.ok) {
          return { ok: false, message: payload.message ?? "Invalid username or password." };
        }

        const next = toAuthSession(payload.data ?? null);
        if (!next) return { ok: false, message: "Your account role is not supported. Contact the admin." };

        applySession(next);
        return { ok: true, role: next.role };
      } catch {
        return { ok: false, message: "Could not reach the server. Check your connection." };
      }
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch {
      // The cookie is cleared locally either way; the server sweeps stale rows.
    }
    applySession(null);
  }, [applySession]);

  function changeRole(nextRole: RoleCode) {
    if (session?.role !== "ADMIN") return;
    setRolePreview(nextRole === "ADMIN" ? null : nextRole);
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

  const permissions = useMemo(() => permissionsFor(role), [role]);
  const labels = useMemo(() => labelsFor(language), [language]);

  return (
    <ActiveRoleContext.Provider
      value={{
        role,
        permissions,
        session,
        isAuthLoaded,
        login,
        logout,
        refreshSession,
        activeDeliveryVehicleId,
        deliveryVehicles,
        changeRole,
        changeDeliveryVehicle,
        addDeliveryVehicle,
        updateDeliveryVehicle,
        language,
        labels,
        changeLanguage
      }}
    >
      <ErpStoreProvider>{children}</ErpStoreProvider>
    </ActiveRoleContext.Provider>
  );
}
