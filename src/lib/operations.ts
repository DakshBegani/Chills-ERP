import { DeliveryVehicle } from "@/lib/local-erp";

export const deliveryUsers = [
  { id: "delivery-1-user", name: "Firoz", phone: "7000988879", vehicleId: "delivery-1" },
  { id: "delivery-2-user", name: "Dharmendra", phone: "7000988880", vehicleId: "delivery-2" },
  { id: "delivery-3-user", name: "Umesh", phone: "7000988881", vehicleId: "delivery-3" }
];

/*
 * One profile per field person. The internal ids (delivery-1, marketing-1, …)
 * are keys in stock references, odometer reports and counter visits, so they
 * never change; only the labels do.
 *
 * Delivery vehicle `number`s are EXACTLY the factory's cart names from
 * tbl_partymaster (category 'Transfer') — CowFiroz, CoWDharmendra, CowUmesh,
 * odd casing included. The factory's stock reports match orders by this string
 * (party_name = cart ⇒ stock loaded into it, dispatch_location = cart ⇒ stock
 * sold out of it), so the spelling here is what keeps both systems in step.
 */
export const defaultVehicles: DeliveryVehicle[] = [
  { id: "marketing-1", number: "P Rajeshwar", driverName: "P Rajeshwar", driverPhone: "7000988877", kind: "MARKETING" },
  { id: "marketing-2", number: "Niket Deshmukh", driverName: "Niket Deshmukh", driverPhone: "7000988878", kind: "MARKETING" },
  { id: "marketing-3", number: "Raju Rao", driverName: "Raju Rao", driverPhone: "", kind: "MARKETING" },
  { id: "delivery-1", number: "CowFiroz", driverName: "Firoz", driverPhone: "7000988879", kind: "DELIVERY" },
  { id: "delivery-2", number: "CoWDharmendra", driverName: "Dharmendra", driverPhone: "7000988880", kind: "DELIVERY" },
  { id: "delivery-3", number: "CowUmesh", driverName: "Umesh", driverPhone: "7000988881", kind: "DELIVERY" }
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
