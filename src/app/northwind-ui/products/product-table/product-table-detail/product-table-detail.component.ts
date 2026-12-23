import { AfterViewInit, Component, EventEmitter, inject, OnInit, OnDestroy, Output, DestroyRef } from '@angular/core';
import { FormBuilder, FormGroup, FormArray, Validators, FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { ProductModel } from '../../../../utilities/models/product';
import { ProductsService }from '../../../../utilities/services/product-table/products.service';

import { Category } from '../../../../utilities/models/category';
import { forkJoin, fromEvent, Observable, of, Subject, throwError } from 'rxjs';
import { catchError, finalize, map, takeUntil } from 'rxjs/operators';
import { CommonModule, Location } from '@angular/common';
import { StockCategoryService } from '../../../../utilities/services/category-stock/category-stock.service';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { notBlank, positiveNumber,reorderNotAboveStock } from '../../../../utilities/validators/custom.validator';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogModule } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

/** What the products page passes in when it opens this form as a dialog. No productId = Add. */
export interface ProductDialogData {
  productId?: string;
}

@Component({
    selector: 'app-product-table-detail',
    standalone: true,
    imports: [
        FormsModule,
        ReactiveFormsModule,
        MatInputModule,
        MatFormFieldModule,
        MatSelectModule,
        MatDialogModule,
        CommonModule
    ],
    templateUrl: './product-table-detail.component.html',
    styleUrl: './product-table-detail.component.scss'
})
export class ProductTableDetailComponent implements OnInit, OnDestroy {
  productForm!:FormGroup;
  errorMessage!:string;
  ratedProduct!:ProductModel;
  isEdit!:boolean;
  productId!:string;
  updateProduct!:ProductModel;
  categories:Category[] = [];
// A PIPE that will deliver the list of categories.
//   categories$          → the $ at the end is a naming habit meaning "this is an observable"
//   Observable<Category[]> → when it delivers, you get an array of Category objects
//   !                    → "trust me, TypeScript, this gets a value before it's used"
//                          (it was set in ngOnInit: this.categories$ = this.getCategories())
// The HTML's `| async` used to subscribe to it and hand the list to the dropdown.
// categories$!: Observable<Category[]>;

  private _categoryService = inject(StockCategoryService)
  // optional: true → when opened as a PAGE these don't exist, so we get null instead of an error.
  private dialogRef = inject<MatDialogRef<ProductTableDetailComponent> | null>(MatDialogRef, { optional: true });
  private dialogData = inject<ProductDialogData | null>(MAT_DIALOG_DATA, { optional: true });

  // OLD-STYLE "OFF SWITCH" for subscriptions (the pattern from before takeUntilDestroyed).
  // WHAT: a Subject that holds nothing (<void>). It only exists to be rung once.
  // HOW:  streams add .pipe(takeUntil(this.destroy$)), meaning "keep going UNTIL destroy$ rings".
  //       Then ngOnDestroy rings it:  this.destroy$.next(); this.destroy$.complete();
  //       and every stream listening for it shuts off.
  // NOW:  takeUntilDestroyed(this.destroyRef) does the same job automatically,
  //       with no Subject and no ngOnDestroy needed.
  private destroy$ = new Subject<void>();

  private destroyRef = inject(DestroyRef);

  constructor(private fb:FormBuilder,
              private route:ActivatedRoute,
              private router:Router,
              private _productsService: ProductsService,
              private location: Location
            ) { }

  ngOnInit(): void {
    /*
    this.route.queryParams.
    pipe(map(params => params['isEdit']), 
    takeUntil(this.destroy$))
    .subscribe(isEdit => {
      this.isEdit = isEdit === 'true'; 
    });
    */

    // WHO OPENED ME? Dialog → use the data I was handed. Page → read the URL.
    if (this.dialogData) {
      this.productId = this.dialogData.productId ?? '';
      this.isEdit = !!this.productId;          // has an ID → edit, none → add
    } else {
      this.productId = this.route.snapshot.paramMap.get('id') ?? '';
      this.isEdit = this.route.snapshot.queryParamMap.get('isEdit') === 'true';
    }

    //this.categories$ = this.getCategories();//replaced by the forkjoin below, which loads the product at the same time as the categories.
    this.productForm = this.fb.group({
      productname:['', [Validators.required, notBlank()]],
      unitPrice:['', [Validators.required, positiveNumber()]],
      quantity:['', Validators.required],
      category:['', Validators.required],
      // When stock drops to this number, it's time to reorder. Can't be negative.
      reorderLevel: [0, [Validators.required, Validators.min(0)]],
      unitsInStock:['', [Validators.required, Validators.min(0)]],
      store: new FormGroup({
        branch: new FormControl(''),
        code: new FormControl('')
      })
    }, {
      // Rules that compare fields go on the GROUP, not on one field.
      validators: [reorderNotAboveStock()]
    });

    if(this.isEdit){
      this.loadFormData();
      //this.callExistingProduct();// replaced by the forkjoin below, which loads the product at the same time as the categories.
    }
  }
  
  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  goBack() { 
    //this.location.back(); 
    this.finish(false);   
  }


  getCategories():Observable<Category[]>{
    return this._categoryService.getCategories().pipe(
      catchError((error) => {
        return throwError(() => error);
      })
    );
  }

  update(productForm: FormGroup){
    var productUpdate = {...this.ratedProduct, 
      "productId": Number(this.productId),
      "productName": productForm.value.productname,
      "quantityPerUnit": productForm.value.quantity,
      "unitPrice": productForm.value.unitPrice,
      "unitsInStock": Number(productForm.value.unitsInStock),
      "reorderLevel": Number(productForm.value.reorderLevel),
      "categoryId": Number(productForm.value.category)}

    // console.log(productUpdate, '--- Produ Update');

    this._productsService.updateProduct(productUpdate).subscribe(product => {
      this._productsService.notifyProductsChanged();
      this.router.navigate(['/products']);
    })
  }

  create(payload:FormGroup){
    // console.log(payload.value);

    let newProduct = {
      categoryId: Number(payload.value.category),
      discontinued: false,
      productName: payload.value.productname,
      quantityPerUnit: payload.value.quantity,
      reorderLevel: Number(payload.value.reorderLevel),
      supplierId: 1,
      unitPrice: payload.value.unitPrice,
      unitsInStock: Number(payload.value.unitsInStock),
      unitsOnOrder: 0
    }
    // console.log(newProduct, '---- new PRODuct');
    this._productsService.createProduct(newProduct).subscribe(product => {
      this._productsService.notifyProductsChanged();
      this.router.navigate(['/products']);
    });
  }

  callExistingProduct(){
    //this.productId = this.route.snapshot.paramMap.get('id') ?? '';
    //const prodId = '999' //force 500;

    this._productsService.getProduct(this.productId).subscribe(product => { 
      this.ratedProduct = product;
      this.productForm.get('productname')?.setValue(this.ratedProduct.productName)
      this.productForm.get('quantity')?.setValue(this.ratedProduct.quantityPerUnit);
      this.productForm.get('unitsInStock')?.setValue(this.ratedProduct.unitsInStock);
      this.productForm.get('unitPrice')?.setValue(this.ratedProduct.unitPrice);
      this.productForm.get('category')?.setValue(this.ratedProduct.categoryId);
      this.productForm.get('reorderLevel')?.setValue(this.ratedProduct.reorderLevel ?? 0);
    },
    error => this.errorMessage = error?.message ?? 'Failed to load product')
  }

  closeDialogBox(){
    //this.closeDialog.emit(false);
    this.router.navigate(['/products']);
  }

  /**
   * WHAT: one exit door for save, create and cancel.
   * WHY:  a dialog closes itself; a page navigates back to the list.
   * HOW:  dialogRef only exists in dialog mode. `saved` tells whoever opened us if anything changed.
   */
  private finish(saved: boolean): void {
    if (this.dialogRef) {
      this.dialogRef.close(saved);
    } else {
      this.router.navigate(['/products']);
    }
  } 

  /**
   * WHAT: loads everything the form needs (categories, plus the product when editing),
   *       then fills the form ONCE when every answer is in.
   * WHY:  the two requests don't need each other, so they can run at the same time.
   *       forkJoin waits for BOTH, so the form never fills before the category list exists.
   * HOW:  forkJoin({ ... }) starts all the requests together and gives back one object
   *       with every answer, under the same names.
   *       CHAIN or RUN TOGETHER?  needs the 1st answer → switchMap;  independent → forkJoin.
   * NOTE: if ANY request fails, forkJoin fails as a whole (no half-filled form).
   */
  loadFormData() {
    console.time('⏱ form load');
    forkJoin({
      categories: this.getCategories(),
      product: this.isEdit ? this._productsService.getProduct(this.productId) : of(null),
    }).pipe(
      finalize(() => console.timeEnd('⏱ form load')),   // runs on success OR failure
      takeUntilDestroyed(this.destroyRef),               // dialog closed early → cancel the requests
    ).subscribe({
      next: ({ categories, product }) => {
        this.categories = categories;
        if (product) {
          this.ratedProduct = product;
          this.productForm.patchValue({                  // fill several fields in one call
            productname: product.productName,
            quantity: product.quantityPerUnit,
            unitsInStock: product.unitsInStock,
            unitPrice: product.unitPrice,
            category: product.categoryId,
            reorderLevel: product.reorderLevel ?? 0,
          });
        }
      },
      error: err => this.errorMessage = err?.message ?? 'Failed to load the form',
    });
  }  
}

