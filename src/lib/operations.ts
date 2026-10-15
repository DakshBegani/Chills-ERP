import { DeliveryVehicle } from "@/lib/local-erp";

export const deliveryUsers = [
  { id: "delivery-1-user", name: "Delivery 1", phone: "7000988879", vehicleId: "delivery-1" },
  { id: "delivery-2-user", name: "Delivery 2", phone: "7000988880", vehicleId: "delivery-2" },
  { id: "delivery-3-user", name: "Delivery 3", phone: "7000988881", vehicleId: "delivery-3" }
];

export const defaultVehicles: DeliveryVehicle[] = [
  { id: "delivery-1", number: "Delivery 1", driverName: "Delivery 1", driverPhone: "7000988879" },
  { id: "delivery-2", number: "Delivery 2", driverName: "Delivery 2", driverPhone: "7000988880" },
  { id: "delivery-3", number: "Delivery 3", driverName: "Delivery 3", driverPhone: "7000988881" }
];

export const vehicles = defaultVehicles;

export const defaultDeliveryVehicleId = vehicles[0].id;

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
