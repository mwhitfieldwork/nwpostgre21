import { Inject, inject, Injectable } from '@angular/core';
import { Observable, of, BehaviorSubject, throwError, Subject } from 'rxjs';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { catchError, tap, map, take } from 'rxjs/operators'
import { ProductModel, ProductApiRow } from '../../../utilities/models/product';
import { environment } from '../../../../environments/environment';
import { Category } from '../../../utilities/models/category';
import { ProductCreateModel } from '../../models/productNew';
import { CategorySale } from '../../models/categorySale';
import { ProductInvoice } from '../../models/productInvoice';
import { ApiService } from '../api/api.service';

const httpOptions = {
  headers: new HttpHeaders({
    'Content-Type': 'application/json',
    Authorization: 'my-auth-token'
  })
};

@Injectable({
  providedIn: 'root'
})
export class ProductsService extends ApiService<ProductApiRow> {
private _http = inject(HttpClient);
protected path = '/api/Product';
private toProduct(row: ProductApiRow): ProductModel {
  return {
    productId: row.productId,
    productName: row.productName,
    categoryId: row.categoryID,     // rename
    supplierId: row.supplierID,     // rename
    quantityPerUnit: row.quantityPerUnit,
    unitPrice: row.unitPrice,
    unitsInStock: row.unitsInStock,
    unitsOnOrder: row.unitsOnOrder,
    reorderLevel: row.reorderLevel,
    discontinued: row.discontinued,
  };
}
/**
 * HOW THE PRODUCTS TABLE KNOWS TO RELOAD
 *
 * Think of a radio station:
 * - refreshSource is the MICROPHONE (a Subject). Only this service can talk into it.
 * - refresh$ is the RADIO (an Observable). Anyone can listen; nobody can talk into it.
 *
 * The products table listens to refresh$. Every time something is said
 * into the microphone, the table fetches the product list again.
 */
private refreshSource = new Subject<void>();      // the microphone (send signals)
refresh$ = this.refreshSource.asObservable();     // the radio (listen only)

url:string = this.baseUrl + '/api';
noapiurl:string = this.baseUrl;
errorMessage:string = '';

  getProducts(): Observable<ProductModel[]> {
    return this.getAll().pipe(
      tap((rows) => console.log(`📦 API sent ${rows.length} products`)),   // peek
      map((rows) => rows                                                    // RxJS map: change the ONE value (the array)
        .filter((row) => !row.isDeleted)                                    // array filter: drop deleted products
        .map((row) => this.toProduct(row))                                  // array map: translate each product
        .sort((a, b) => b.productId - a.productId)),                        // newest first (as before)
      tap((products) => console.log('✅ First clean product:', products[0])), // peek
    );
  }

  getCategories(): Observable<Category[]> {
    var response = this._http.get<Category[]>(`${this.noapiurl}/Category/`)
      .pipe(
        tap(items => {
          //this.nwDataChanged.next(items);
          // console.log(this.url)
        }),
        catchError(this.handleError),
      )

    return response
  }

  getProduct(productId: string): Observable<ProductModel> {
    return this.getById(productId).pipe(
      map((row) => this.toProduct(row))   // same translator, so one shape everywhere
    );
  }


  createProduct(product: ProductCreateModel): Observable<ProductModel> {
    let url = `${this.url}/Product/AddProduct`;
    let newProduct = JSON.stringify(product)
    var response = this._http.post<ProductModel>(url, newProduct, httpOptions);
    // console.log(url);
    return response;
  }

  createProductInvoice(productIds: number[]): Observable<{ message: string }> {
    const url = `${this.noapiurl}/Invoice`;
    return this._http.post<{ message: string }>(url, { productIds });
  } 

  /**
   * WHAT: Saves an edited product.
   * WHY:  The API's PUT needs the WHOLE product, ID included (it checks the
   *       URL ID matches the body ID). It replies with NoContent, so nothing comes back.
   * HOW:  Send the full ProductModel; use its own productId for the URL.
   */
  updateProduct(product: ProductModel): Observable<void> {
    const url = `${this.url}/Product/${product.productId}`;
    return this._http.put<void>(url, product, httpOptions);
  }


  
  updateSalesDashboardProduct(product: ProductModel, productId:string): Observable<ProductModel> {
    let url = `${this.url}/Product/${productId}`;
    let newProduct = JSON.stringify(product)
    // console.log(url);
    var response = this._http.put<ProductModel>(url, newProduct, httpOptions);
    return response;
  }

  /**
   * Deletes one product on the API.
   *
   * ASYNC: the API answers later, so this returns an Observable
   * (a callback promise) instead of a result.
   * Nothing happens until the component SUBSCRIBES to it.
   *
   * tap() lets us do something extra when the answer arrives,
   * without changing the answer itself.
   * Here: once the delete succeeds, tell the table to reload.
   */
  deleteProduct(id: number): Observable<void> {
    const url = `${this.url}/Product/${id}`;
    return this._http.delete<void>(url).pipe(
      tap(() => this.notifyProductsChanged())   // delete worked, so reload the table
    );
  } 

  /**
   * WHAT: asks the API for products whose name contains `name`.
   * WHY:  the search box now asks the server instead of filtering in the browser.
   * HOW:  HttpParams builds "?name=cho" safely (spaces and symbols get encoded),
   *       then the same toProduct translator as getProducts() cleans each row.
   */
  searchProducts(name: string): Observable<ProductModel[]> {
  const params = new HttpParams().set('name', name);
  return this._http
    .get<ProductApiRow[]>(`${this.url}/Product/search`, { params })
    .pipe(
      map((rows) => rows.map((row) => this.toProduct(row))),   // RxJS map → array map (Session 18)
    );
  }

  /**
   * Says "products changed!" into the microphone.
   * It sends no data, just the signal (that's what <void> means).
   * The table hears it and reloads its own list.
   */
  notifyProductsChanged() {
    this.refreshSource.next();
  }
}
