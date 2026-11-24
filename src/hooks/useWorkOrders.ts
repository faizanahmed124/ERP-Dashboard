import type { WorkOrderReport } from "../data/workOrderData";
import { fetchWorkOrders } from "../api/workOrderApi";
import { useLiveData, type LiveDataState } from "./useLiveData";

export function useWorkOrders(): LiveDataState<WorkOrderReport> {
  return useLiveData(fetchWorkOrders);
}
