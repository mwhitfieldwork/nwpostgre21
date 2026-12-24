import { Component, computed, effect, EventEmitter, inject, Input, OnInit, Output, signal, SimpleChange, SimpleChanges, ViewChild } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { DonutChartComponent } from "./donut-chart/donut-chart.component";
import { OrderHistoryComponent } from "../order-history/order-history.component";
import { UserSessionService } from '../../utilities/services/user-session/user-session.service';
import { TooltipDirective } from '../../utilities/directives/tooltip/tooltip.directive';
import { CardBasicComponent } from '../../shared/card-basic/card-basic.component';
import { AsyncPipe, CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Drivers } from '../../utilities/models/drivers';
import { BarChartComponent } from "./bar-chart/bar-chart.component";
import { SalesTotalCardsComponent } from "./sales-total-cards/sales-total-cards.component";
//import { DatePickerFilterComponent } from "../../shared/date-picker-filter/date-picker-filter.component";
import { DashboardService } from '../../utilities/services/dashboard/dashboard.service';
import { catchError, map, Observable, of, switchMap } from 'rxjs';
import { SalesTotal } from '../../utilities/models/salesTotal';
import {MatCalendar, MatDateRangePicker } from '@angular/material/datepicker';
import { SalesOverview } from '../../utilities/models/sales-overview';
import { ScrambleTextDirective } from '../../utilities/directives/label-animation/scramble-text.directive';
import { LineChartComponent } from './line-chart/line-chart.component';
import { CandlestickChartComponent } from './candlestick-chart/candlestick-chart.component';
import { DateRange } from '../../shared/date-picker-filter/date-picker-filter.component';
import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DateRangeService } from '../../utilities/services/date-range/date-range.service';

@Component({
    selector: 'app-dash',
    standalone: true,
    imports: [
    MatCardModule,
    DonutChartComponent,
    OrderHistoryComponent,
    TooltipDirective,
    CardBasicComponent,
    CurrencyPipe,
    BarChartComponent,
    LineChartComponent,
    SalesTotalCardsComponent,
    //DatePickerFilterComponent,
    MatCalendar,
    DatePipe,
    AsyncPipe,
    DecimalPipe,
    ScrambleTextDirective,
    CandlestickChartComponent,
],
    templateUrl: './dash.component.html',
    styleUrl: './dash.component.scss'
})
export class DashComponent implements OnInit {
  private _dateRangeService = inject(DateRangeService);
  private _destroyRef = inject(DestroyRef);

  @ViewChild(MatDateRangePicker) rangePicker!: MatDateRangePicker<Date>;
  @Input() beginningValue:Date= new Date();
  @Input() endingValue:Date= new Date();

  beginningDate: Date = new Date(1996, 9, 10);
  endingDate: Date = new Date(1996, 9, 31, 23, 59, 59, 999);
  max:Date = new Date(1997,12, 30);
  min: Date = new Date(1996, 2, 15)
  
  totalOrders:number = 12873;
  averageOrderPrice:number = 5433.32;
  averageTicketPrice:number = 708.12;
  backpackAverage:number = 1234.09;
  averageSaleCost:number = 23468.09;
  basicCost:number = 1180.09;
  salesTotals: SalesTotal[] = [];
  welcomeName!:string;
  // The date range the candlestick chart uses (null = chart's default weeks)
  candleDateRange: DateRange | null = null;
    /** true when the candle chart is showing a wider range than the user picked */
  candleRangeWidened = false;

  drivers: Drivers[] = [
    {id:1, name: 'Water', cost: 185.2},
    {id:2, name: 'Coal', cost: 41.3},
    {id:3, name: 'Gas', cost: 12.2},
  ]
  private  _userSessionService = inject(UserSessionService);
  private _dashService = inject(DashboardService)
  
  //the type for this property can only be one of the three 
  //specified union types
  currentStatus!: 'online' | 'offline'| 'unknown'
  chartView: 'growth' | 'category' = 'growth'; 
  overview$!: Observable<SalesOverview>;

  constructor() {}

    ngOnInit() {
     // The dashboard has no resolver: each card loads its own data,
     // so the page opens right away. Only the greeting is set here.
     this.welcomeName = this._userSessionService.currentUser!.firstname;

     // Listen for date ranges from the nav bar picker.
    // Fires right away with the current range, then again on every new pick.
    this._dateRangeService.range$
    .pipe(takeUntilDestroyed(this._destroyRef))   // stop listening when we leave the dashboard
    .subscribe(range => {
      this.beginningDate = range.beginningDate;   // new Date objects → child charts' ngOnChanges fire
      this.endingDate = range.endingDate;
      this.overview$ = this.loadSalesOverview();  // refresh the cards
    });
   }

  /**
   * WHAT: Makes sure the candle chart always gets at least 12 months.
   * WHY:  Weekly candles look empty on short ranges (only a few bars).
   *       The other charts are fine with short ranges, so only candles get this.
   * HOW:  Keep the user's END date. If the start is less than a year before it,
   *       move the start back to exactly one year before the end.
   */
  private atLeastOneYear(range: { beginningDate: Date; endingDate: Date }) {
    const end = new Date(range.endingDate);
    const oneYearBefore = new Date(end);
    oneYearBefore.setFullYear(end.getFullYear() - 1);

    const start = new Date(range.beginningDate);
    this.candleRangeWidened = start > oneYearBefore;

    return {
      beginningDate: this.candleRangeWidened ? oneYearBefore : start,
      endingDate: end
    };
  }


  onDateRangeSelected(dateRange: { beginningDate: Date; endingDate: Date }) {
    this.beginningDate = new Date(dateRange.beginningDate);

      this.endingDate = new Date(dateRange.endingDate);
      this.endingDate.setHours(23, 59, 59, 999); // end of day

      // Convert to ISO for backend
      const beginningIso = this.beginningDate.toISOString();
      const endingIso = this.endingDate.toISOString();

      //reassigns the the collection  when the dates are chosen
     this.overview$ = this.loadSalesOverview();

    //this.candleDateRange = dateRange; // also send it to the candlestick chart
    // Candles need at least a year to look right; other charts use the exact range.
    this.candleDateRange = this.atLeastOneYear(dateRange);    
  }   

  // WHAT: Loads the sales rows for the picked date range and turns them into
  //       the numbers the dashboard cards show (total, this month, top categories...).
  // WHY:  The cards need one ready-made summary object, not raw rows.
  // HOW:  One request, with a backup request only if the first comes back empty.
  //
  // CHAIN or RUN TOGETHER? (rule of thumb)
  //   - The 2nd request NEEDS the 1st answer      → chain them      (switchMap)
  //   - The requests DON'T need each other        → run together    (forkJoin)
  //   Here the backup (getAllSales) only runs if the first answer is empty,
  //   so it depends on the first answer → switchMap is the right choice.
  loadSalesOverview(): Observable<SalesOverview>{
    return this._dashService
      .getSalesByDateRangeNoCache(this.beginningDate.toISOString(), this.endingDate.toISOString())
      .pipe(
        // CHAIN: wait for the date-range answer first.
        // Rows found → keep them (of(rows)). None → ask for ALL sales instead.
        // This can't be a forkJoin: we don't know if we need getAllSales
        // until the first answer arrives.
        switchMap(rows => rows.length ? of(rows) : this._dashService.getAllSales()),

        // Runs ONCE on the whole array (RxJS map), and builds the summary.
        map(rows => {
          const months = rows.map(r => r.orderDate.slice(0, 7));
          const latestMonth = months.reduce((max, m) => (m > max ? m : max), '');
          const sinceDate = rows
            .map(r => r.orderDate.slice(0, 10))
            .reduce((min, d) => (d < min ? d : min), rows[0]?.orderDate.slice(0, 10) ?? '');

          // Add up units and sales per category
          const byCategory = new Map<string, { units: number; sales: number }>();
          rows.forEach(r => {
            const current = byCategory.get(r.categoryName) ?? { units: 0, sales: 0 };
            current.units += r.quantity;
            current.sales += r.lineTotal;
            byCategory.set(r.categoryName, current);
          });

          const topCategories = [...byCategory.entries()]
            .map(([name, t]) => ({ name, ...t }))
            .sort((a, b) => b.sales - a.sales)
            .slice(0, 3);

          // TODO (carryover): this adds up the UNIT PRICES of only the first 20 rows,
          // not real sales. Check what the card is supposed to show.
          const overallSales =  rows
            .slice(0, 20)                    
            .map(r => r.unitPrice)           
            .reduce((sum, price) => sum + price, 0);  

          // TODO (carryover): Math.random() shuffles the rows, so this picks
          // 3 RANDOM rows, not the top 3. Sort by quantity (or lineTotal) instead.
          const topUnits = [...rows]
          .sort(() => Math.random() - 0.5)
          .slice(0, 3)

          /* console.log('returnobject ------', {
            total: rows.reduce((s, r) => s + r.lineTotal, 0),
            sinceDate,
            thisMonth: rows
              .filter(r => r.orderDate.startsWith(latestMonth))
              .reduce((s, r) => s + r.lineTotal, 0),
            topCategories,
            overallSales,
            topUnits
          }); */

          return {
            total: rows.reduce((s, r) => s + r.lineTotal, 0),
            sinceDate,
            thisMonth: rows
              .filter(r => r.orderDate.startsWith(latestMonth))
              .reduce((s, r) => s + r.lineTotal, 0),
            topCategories,
            overallSales,
            topUnits
          };
        }),

        // If either request fails, show empty cards instead of breaking the dashboard.
        catchError(err => {
          console.error('Overview failed to load', err);
          return of({ total: 0, 
            sinceDate: '', 
            thisMonth: 0, 
            topCategories: [], 
            overallSales:0,
            topUnits:[] });
        })
      );
  }

}

