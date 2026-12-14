import { Component, OnInit, ViewChild, Inject, DestroyRef, AfterViewInit, inject, OnDestroy, ContentChild, ElementRef } from '@angular/core';
import { Observable, of, Subscription, retry, Subject } from 'rxjs';
import { ProductModel, ProductApiRow } from '../../../utilities/models/product';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import {MatDialog, MatDialogRef, MAT_DIALOG_DATA, MatDialogConfig} from '@angular/material/dialog'
import {FormGroup, FormControl, FormBuilder, Validators, AbstractControl, ValidatorFn, FormArray, ReactiveFormsModule, FormsModule} from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, filter, map, startWith, switchMap, take, tap, finalize, exhaustMap } from 'rxjs/operators';
import { ProductsService } from '../../../utilities/services/product-table/products.service';
import { ProductTableDetailComponent, ProductDialogData } from "./product-table-detail/product-table-detail.component";
import { ConfirmDeleteDirective } from '../../../utilities/directives/safe-link/confirmDelete.directive';
import { RatingComponent } from "../../../shared/rating/rating.component";
import { RowDisplayFactory } from '../../../utilities/factories/row-display.factory';
import { UserSessionService } from '../../../utilities/services/user-session/user-session.service';
import { AsyncPipe } from '@angular/common';
import { SelectionModel } from '@angular/cdk/collections';
import { MatCheckboxChange } from '@angular/material/checkbox';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { ProductInvoice } from '../../../utilities/models/productInvoice';
import { MatSnackBar } from '@angular/material/snack-bar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { StockStatusPipe } from '../../../utilities/pipes/stock-status/stock-status.pipe';
import { IfAdminDirective } from '../../../utilities/directives/if-admin/if-admin.directive';
import { BreakpointObserver } from '@angular/cdk/layout';

@Component({
    selector: 'app-product-table',
    templateUrl: './product-table.component.html',
    styleUrl: './product-table.component.scss',
    providers: [
        ProductsService
    ],
    standalone: true,
    imports: [
    FormsModule,
    MatTableModule,
    MatPaginatorModule,
    MatSortModule,
    MatFormFieldModule,
    MatInputModule,       
    MatIconModule,      
    MatButtonModule, 
    ReactiveFormsModule,
    RouterOutlet,
    RouterLink,
    ConfirmDeleteDirective,
    RatingComponent,
    AsyncPipe,
    MatCheckboxModule,
    StockStatusPipe,
    IfAdminDirective
]
})
export class ProductTableComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild(MatPaginator) set paginator(mp: MatPaginator) {
    if (mp) {
      this.dataSource.paginator = mp;
    }
  }

  @ViewChild(MatSort) set sort(ms: MatSort) {
    if (ms) {
      this.dataSource.sort = ms;
    }
  }
  //paginator!: MatPaginator;
  
  @ContentChild('h1') title!: ElementRef<HTMLElement>;
  // WHAT: a doorbell for the Get Invoice Email button.
  // WHY:  every click rings it; the listener in ngOnInit decides which rings reach the API.
  // HOW:  getEmailInvoice() calls .next(ids); exhaustMap ignores rings while an email is sending.
  private invoiceClick$ = new Subject<number[]>();
  private rowFactory = inject(RowDisplayFactory);
  private _userSessionService = inject(UserSessionService);
  private snackbar = inject(MatSnackBar);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private dialog = inject(MatDialog);
  private breakpoints = inject(BreakpointObserver);   // CDK tool that answers "how wide is the screen?"  
  
  protected readonly Math = Math;
  private statuses = ['In Stock', 'Low Stock', 'Backordered'];
  public colors = [
  '#FF0000', // warmest red
  '#ff8c00', // warm orange
  '#bfa939', // mustard yellow
  '#dadd32', // yellow-green
  '#2ecc71', // cool green
  '#673AB7', // cool purple
  '#8e8e8e', // neutral gray
  '#00A2FF'  // coolest blue
  ];

  isLoading: boolean = false;
  isChildActive: boolean = false;
  loadError = '';   // friendly message when products can't load

  displayedColumns!: string[]

  products$!: Observable<ProductModel[]>;
  products: ProductModel[] = [];
  productInvoiceList: ProductModel[] = [];
  dataSource: MatTableDataSource<ProductModel> = new MatTableDataSource();
  selection = new SelectionModel<ProductModel>(true, []);
  productID!:number;
  stars:string[] = [];
  index!:number
  productsList!:Subscription;
  isEdit: boolean = false;
  isOpenDialog:boolean = false;
  id?: string | null;
  updatedList:ProductModel[] = [];
  emailInvoice!: ProductInvoice;
  isEmailable:boolean = false;
  isAdmin:boolean = false;

  /** The search box's value. nonNullable = reset() goes back to '' (not null). */
searchControl = new FormControl('', { nonNullable: true });

  constructor(
    private _productsService: ProductsService, 
    private router:Router) { 
    }

  get user$() {
    return this._userSessionService.user$;
  }

  ngOnInit(): void {
    this.isLoading = true;
    /**
     * WHAT: products$ delivers the list of products, a fresh list every time refresh$ rings.
     * WHY:  so the table reloads itself after a save or delete, not only when the page opens.
     *       refresh$ is a DOORBELL (plain Subject): it only rings, it holds nothing. A page that
     *       opens late would miss earlier rings, so startWith "rings it once" to load right away.
     *       (A BehaviorSubject is a WHITEBOARD: latecomers see the latest value, no startWith needed.)
     * HOW:  the `| async` pipe in the HTML subscribes when the page opens and unsubscribes when
     *       it closes. refresh$ never finishes on its own, but the async pipe turns it off for us.
     * ERRORS: retry(1) tries once more; catchError shows loadError + an empty table;
     *       finalize ALWAYS hides the spinner. All inside switchMap, so refresh$ survives a failure.
     */ 
    this.products$ = this._productsService.refresh$.pipe(
      startWith(undefined),
      tap(() => this.loadError = ''),               // new load → clear any old message
      switchMap(() =>
        this.getProducts().pipe(
          retry(1),                                  // 1. failed? try once more
          catchError(() => {                         // 2. still failed? say so, show an empty table
            this.loadError = "We couldn't load products right now. Please try again.";
            return of([] as ProductModel[]);
          }),
          finalize(() => this.isLoading = false),    // 3. ALWAYS hide the spinner at the end
        )
      )
    );    
    
    this.user$.pipe(takeUntilDestroyed(this.destroyRef)) // auto-unsubscribe when the page closes
    .subscribe(user => {
        const isAdmin = !!user?.admin;
        this.isAdmin = isAdmin;

        this.displayedColumns = isAdmin
          ? [
              'select',
              'displayName',
              'stock',
              'stockStatus',
              'price',
              'discontinued',
              'rating',
              'edit',
              'delete'
            ]
          : [
            'select',
            'displayName',
            'stock',
            'stockStatus',
            'price',
            'discontinued',
            'rating'           
            ];
      }); 
      
    /**
     * Is a child page (details/new, details/:id, summary) showing?
     * WHY here and not in (activate)/(deactivate) on the router-outlet:
     * those fire WHILE Angular is drawing, which caused the NG0100 error.
     * Router events fire BETWEEN draws, so the value is settled before Angular checks it.
     */
    this.isChildActive = !!this.route.firstChild;   // right on first load (e.g. a refresh on /products/summary)
    this.router.events
      .pipe(
        filter(e => e instanceof NavigationEnd),       // only after a navigation finishes
        takeUntilDestroyed(this.destroyRef)            // auto-unsubscribe when the page closes
      )
      .subscribe(() => this.isChildActive = !!this.route.firstChild);      

      // 1. Teach the table HOW to match: product name only, ignoring upper/lower case
      this.dataSource.filterPredicate = (row: ProductModel, text: string) =>
        row.productName.toLowerCase().includes(text);

      /* 2. Filtering in Angular(no API) → the table's dataSource does the actual filtering. The search box
      this.searchControl.valueChanges.pipe(
        //tap((raw) => console.log('⌨️ key:', raw)),      // peek: fires on EVERY keystroke
        map((raw) => raw.trim().toLowerCase()),           // "  Cho " → "cho"
        debounceTime(300),                                // wait until typing pauses for 300 ms
        distinctUntilChanged(),                           // skip if the text is the same as last time
        takeUntilDestroyed(this.destroyRef),              // forever pipe → turn off when the page closes (Session 19!)
      ).subscribe((text) => {
       // console.log('🔎 filtering for:', text);           // fires once per pause
        this.dataSource.filter = text;                    // MatTableDataSource does the actual filtering
        this.dataSource.paginator?.firstPage();           // jump back to page 1 so results are visible
      }); 
      */
      
    /**
     * WHAT: searches products on the API as the user types.
     * WHY:  debounceTime + distinctUntilChanged cut how many requests START;
     *       switchMap CANCELS a request that's still running when a newer search arrives,
     *       so a slow old answer can never overwrite a newer one.
     * HOW:  valueChanges never finishes, so takeUntilDestroyed turns it off when the page closes.
     */
      this.searchControl.valueChanges.pipe(
        map((raw) => raw.trim()),                         // the API ignores case, so no lowercase needed
        debounceTime(300),
        distinctUntilChanged(),
        tap((text) => console.log('🔎 searching API for:', text)),
        switchMap((text) =>                               // new text → drop the old request, start a new one
          this._productsService.searchProducts(text).pipe(
            catchError(() => of([]))                      // one failed search must not kill the search box
          )
        ),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe((products) => {
        this.dataSource.data = products;                  // the table shows the API's answer
        this.dataSource.paginator?.firstPage();
      });     
      

  // exhaustMap = an elevator call button.
  //   - The first click starts the request (the elevator is coming).
  //   - Clicks WHILE the request is running are thrown away (not queued).
  //   - Once the request finishes, the next click is accepted again.
  //
  // Compared with switchMap (product search, Session 22):
  //   switchMap   -> a new value CANCELS the old request; the NEWEST wins.
  //                  Good for search: we want the latest text.
  //   exhaustMap  -> a new value is IGNORED while busy; the FIRST wins.
  //                  Good for a send button: one click = one email, no duplicates.
  //
  // Order matters:
  //   The 🔔 tap sits BEFORE exhaustMap, so it sees every click.
  //   The 📧 tap sits INSIDE exhaustMap, so it only runs for requests that were allowed through.
  //     
    this.invoiceClick$.pipe(
      tap(ids => console.log('🔔 click', ids)),
      exhaustMap(ids =>
        this._productsService.createProductInvoice(ids).pipe(
          tap(() => console.log('📧 sent')),
          catchError(err => {
            console.error('Invoice failed', err);
            return of(null);
          })
        )
      ),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();      
  }

  ngAfterViewInit(): void {
    this.productsList = this.products$.subscribe(data => {
      this.dataSource.data = data;
    });
  }

  ngAfterContentInit(): void { //guarantees to have access to the content child
    //this.title.nativeElement.textContent = 'Products'; 
  }

  ngOnDestroy(): void {
    if(this.productsList) this.productsList.unsubscribe();
  }

  getProducts(): Observable<ProductModel[]> {
    return this._productsService.getProducts().pipe(
      map(products => this.rowFactory.createMany(products, this.statuses))
    );
  }

  /*
  (onSelectProductDetails(productId:string){
    this.router.navigate(['/products', 'details', productId], {
      queryParams: { isEdit: true }
    });
  }

  onSelectNewProductDetails(){
    this.router.navigate(['/products', 'details', 'new']);;
  }
 */

 onSelectProductDetails(productId: string) {
  if (this.isPhone()) {
    // Phone → full page (dialogs are cramped on small screens)
    this.router.navigate(['/products', 'details', productId], { queryParams: { isEdit: true } });
    return;
  }
  this.openProductDialog({ productId });   // Desktop → dialog with the ID handed over
}

onSelectNewProductDetails() {
  if (this.isPhone()) {
    this.router.navigate(['/products', 'details', 'new']);
    return;
  }
  this.openProductDialog({});              // no ID → the form knows it's "Add"
}

/** True on phone-sized screens. Same idea as a CSS media query, but in TypeScript. */
private isPhone(): boolean {
  return this.breakpoints.isMatched('(max-width: 768px)');
}

/**
 * WHAT: pops the product form up over the table.
 * WHY:  keeps the user on the list (no page change) on desktop.
 * HOW:  the dialog moves keyboard focus inside on open (autoFocus) and puts it back on the
 *       Edit/Add button you clicked when it closes (restoreFocus). Esc closes it for free.
 */
private openProductDialog(data: ProductDialogData): void {
  this.dialog.open<ProductTableDetailComponent, ProductDialogData, boolean>(ProductTableDetailComponent, {
    data,
    width: '560px',
    maxWidth: '95vw',
    autoFocus: 'first-tabbable',
    restoreFocus: true,
  });
} 
 
  addRating(products:ProductModel[]):void {
  }

  /** Rings the refresh$ doorbell, so products$ loads again (it runs the same pipe from Step 2). */
  retryLoad(): void {
    this.isLoading = true;
    this._productsService.notifyProductsChanged();
  }
  /**
   * Runs after the user confirms a delete (through the confirmDelete directive).
   *
   * 1. Asks the API to delete the product (async, so the answer comes later).
   * 2. On success: the service already told the table to reload (refresh$),
   *    so here we just show a message and remove it from the invoice list.
   * 3. On failure: show an error message. Nothing is removed.
   */
  deleteProduct(product: ProductModel) {
    this._productsService.deleteProduct(product.productId).subscribe({
      next: () => {
        // If it was ticked for the invoice, take it off that list too.
        this.removeFromEmailList(product);
        this.snackbar.open(`${product.productName} was deleted.`, 'OK', {
          duration: 3000,
          panelClass: 'grit-snackbar-success'
        });
      },
      error: err => {
        console.error('Delete failed', err);
        this.snackbar.open(`Couldn't delete ${product.productName}. Please try again.`, 'OK', {
          duration: 4000,
          panelClass: 'grit-snackbar-warning'
        });
      }
    });
  }

  addToEmailList(selectedProduct: ProductModel) {
    this.productInvoiceList = [...this.productInvoiceList, selectedProduct];
    this.isEmailable = true;
  }

  getEmailInvoice() {
    const productIds = this.productInvoiceList.map(p => p.productId);
    if (!productIds.length) return;

     this.invoiceClick$.next(productIds);
  }


  removeFromEmailList(row:ProductModel){
    this.productInvoiceList = this.productInvoiceList.filter(
      item => item.productId !== row.productId
    );

    // Nothing left to email → the invoice button shouldn't be active.
    this.isEmailable = this.productInvoiceList.length > 0;
  }

  onCheckboxChange(event: MatCheckboxChange, row: ProductModel): void {
    if (event.checked) {
        this.addToEmailList(row);
    } else {
        this.removeFromEmailList(row);
    }
  }

  toggleAllRows() {
    if (this.isAllSelected()) {
      this.selection.clear();
    } else {
      this.dataSource.data.forEach(row => this.selection.select(row));
    }
  }

  isAllSelected() {
    const numSelected = this.selection.selected.length;
    const numRows = this.dataSource.data.length;
    return numSelected === numRows;
  }  
}



