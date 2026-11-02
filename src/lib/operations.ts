import { DeliveryVehicle } from "@/lib/local-erp";

export const deliveryUsers = [
  { id: "delivery-1-user", name: "Delivery 1", phone: "7000988879", vehicleId: "delivery-1" },
  { id: "delivery-2-user", name: "Delivery 2", phone: "7000988880", vehicleId: "delivery-2" },
  { id: "delivery-3-user", name: "Delivery 3", phone: "7000988881", vehicleId: "delivery-3" }
];

// One profile per field person: logins are marketing001-004 and delivery001-003 (in this order).
export const defaultVehicles: DeliveryVehicle[] = [
  { id: "marketing-1", number: "Marketing 1", driverName: "Marketing 1", driverPhone: "7000988877", kind: "MARKETING" },
  { id: "marketing-2", number: "Marketing 2", driverName: "Marketing 2", driverPhone: "7000988878", kind: "MARKETING" },
  { id: "marketing-3", number: "Marketing 3", driverName: "Marketing 3", driverPhone: "", kind: "MARKETING" },
  { id: "marketing-4", number: "Marketing 4", driverName: "Marketing 4", driverPhone: "", kind: "MARKETING" },
  { id: "delivery-1", number: "Delivery 1", driverName: "Delivery 1", driverPhone: "7000988879", kind: "DELIVERY" },
  { id: "delivery-2", number: "Delivery 2", driverName: "Delivery 2", driverPhone: "7000988880", kind: "DELIVERY" },
  { id: "delivery-3", number: "Delivery 3", driverName: "Delivery 3", driverPhone: "7000988881", kind: "DELIVERY" }
];

export const vehicles = defaultVehicles;

export const defaultDeliveryVehicleId = vehicles.find((vehicle) => vehicle.kind === "DELIVERY")?.id ?? vehicles[0].id;

export function deliveryUserForVehicle(vehicleId: string, vehicle?: DeliveryVehicle) {
  const savedUser = deliveryUsers.find((user) => user.vehicleId === vehicleId);
  if (vehicle) {
    return {
      id: `${vehicle.id}-user`,
      name: vehicle.driverName || vehicle.number,
      phone: vehicle.driverPhone,
      vehicleId: vehicle.id
    };
  }
  return savedUser ?? deliveryUsers[0];
}
