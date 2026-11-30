//import { OrderDetails } from "./order-detail";

export interface ProductModel {
    productId:number;
    categoryId: number;
    discontinued?: boolean;
    productName: string;
    quantityPerUnit?: string;
    reorderLevel?: number;
    supplierId?: number;
    unitPrice: number;
    unitsInStock?: number;
    unitsOnOrder?: number;
}

export interface ProductApiRow {
  productId: number;
  productName: string;
  supplierID: number;        // ← capital ID, as the API sends it
  categoryID: number;        // ← capital ID, as the API sends it
  quantityPerUnit: string;
  unitPrice: number;
  unitsInStock: number;
  unitsOnOrder: number;
  reorderLevel: number;
  discontinued: boolean;
  isDeleted: boolean;
}