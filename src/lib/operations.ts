import { DeliveryVehicle } from "@/lib/local-erp";

export const deliveryUsers = [
  { id: "delivery-1-user", name: "Firoz Ahmed", phone: "7000988879", vehicleId: "delivery-1" },
  { id: "delivery-2-user", name: "Dharmendra Markande", phone: "7000988880", vehicleId: "delivery-2" },
  { id: "delivery-3-user", name: "Umesh Banjare", phone: "7000988881", vehicleId: "delivery-3" }
];

/*
 * One profile per field person. The internal ids (delivery-1, marketing-1, …)
 * are keys in stock references, odometer reports and counter visits, so they
 * never change; only the labels do.
 *
 * Names are the factory's, letter for letter:
 *   carts     — tbl_vehiclemaster.cowaccountname (CoWFiroz, CoWDharmendra,
 *               CoWUmesh); written into orders as party_name / dispatch_location,
 *               which is what the factory's stock reports match on.
 *   drivers   — tbl_vehiclemaster.vehicleowner.
 *   marketing — tbl_employee_master.employee_name (Emp003…Emp006); the DSR
 *               mirror finds the employee_id by this name.
 */
export const defaultVehicles: DeliveryVehicle[] = [
  { id: "marketing-1", number: "P Rajeshwar", driverName: "P Rajeshwar", driverPhone: "7000988877", kind: "MARKETING" },
  { id: "marketing-2", number: "Niket Deshmukh", driverName: "Niket Deshmukh", driverPhone: "7000988878", kind: "MARKETING" },
  { id: "marketing-3", number: "Raju Rao", driverName: "Raju Rao", driverPhone: "", kind: "MARKETING" },
  { id: "marketing-4", number: "Pankaj Kumar", driverName: "Pankaj Kumar", driverPhone: "", kind: "MARKETING" },
  { id: "delivery-1", number: "CoWFiroz", driverName: "Firoz Ahmed", driverPhone: "7000988879", kind: "DELIVERY" },
  { id: "delivery-2", number: "CoWDharmendra", driverName: "Dharmendra Markande", driverPhone: "7000988880", kind: "DELIVERY" },
  { id: "delivery-3", number: "CoWUmesh", driverName: "Umesh Banjare", driverPhone: "7000988881", kind: "DELIVERY" }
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
