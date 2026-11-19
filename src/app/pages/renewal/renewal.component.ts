import { Component, OnInit, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

const API = 'https://nutricion-api.mediazeta.com';
const TERMS_VERSION = '1.0';

type PublicPlan = {
  id: string;
  code?: string;
  name: string;
  user_price?: number | string;
  currency?: string;
  period_days?: number;
};

type LoginResponse = {
  token?: string;
  user?: { email?: string };
};

type SubscriptionResponse = {
  subscriptionPlanId?: string;
  currentPeriodEnd?: string | null;
};

type RedsysForm = {
  action?: string;
  signatureVersion?: string;
  merchantParameters?: string;
  signature?: string;
};

@Component({
  selector: 'app-renewal',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="min-h-[75vh] bg-cream-2 px-4 py-12 sm:py-20">
      <div class="mx-auto grid max-w-5xl gap-8 lg:grid-cols-[1fr_0.85fr] lg:items-start">
        <div class="rounded-3xl bg-white p-6 shadow-sm sm:p-9">
          <a [routerLink]="['/contratar']" [queryParams]="{plan: planKey}" class="text-sm font-semibold text-forest hover:text-mint">← Volver al plan</a>
          <p class="mt-8 text-xs font-bold uppercase tracking-[.18em] text-mint">Renovación segura</p>
          <h1 class="mt-2 text-3xl font-extrabold tracking-tight text-forest sm:text-4xl">Renueva tu suscripción</h1>
          <p class="mt-3 text-sm leading-6 text-muted">Identificaremos tu cuenta y el plan asociado antes de iniciar el pago en Redsys.</p>

          @if (error()) { <div role="alert" class="mt-5 rounded-xl bg-warm-soft p-3 text-sm text-ink">{{ error() }}</div> }

          @if (loadingPlans()) {
            <p class="mt-8 animate-pulse text-sm text-muted">Cargando planes…</p>
          } @else {
            <form [formGroup]="form" (ngSubmit)="submit()" class="mt-7 space-y-4">
              <label class="block text-sm font-semibold">Nombre de usuario
                <input formControlName="username" autocomplete="username" class="renewal-input mt-1.5" placeholder="Tu nombre de usuario" />
              </label>
              <label class="block text-sm font-semibold">Email de la cuenta
                <input formControlName="email" type="email" autocomplete="email" class="renewal-input mt-1.5" placeholder="nombre@correo.com" />
              </label>
              <label class="block text-sm font-semibold">Contraseña
                <input formControlName="password" type="password" autocomplete="current-password" class="renewal-input mt-1.5" placeholder="Tu contraseña" />
              </label>
              <label class="flex gap-3 rounded-xl border border-ink/10 bg-cream p-3 text-sm leading-5">
                <input type="checkbox" formControlName="renewalConsent" class="mt-1 accent-forest" />
                <span>Autorizo el cobro de <strong>{{ displayPrice() }}</strong> hoy y cada {{ selectedPlan()?.period_days }} días, con renovación automática hasta que la cancele. Acepto los <a routerLink="/legal/terminos-suscripcion" target="_blank" class="font-semibold text-forest underline">términos de contratación</a>.</span>
              </label>
              <button type="submit" [disabled]="submitting() || !selectedPlan()" class="flex w-full items-center justify-center gap-2 rounded-full bg-forest px-6 py-4 text-sm font-bold text-white transition hover:bg-forest-2 disabled:cursor-wait disabled:opacity-60">
                {{ submitting() ? 'Comprobando cuenta…' : 'Continuar al pago' }} <span aria-hidden="true">→</span>
              </button>
              <p class="text-center text-xs leading-5 text-muted">El usuario, email y contraseña se validan con Nutrepe. El pago se procesa en Redsys.</p>
            </form>
          }
        </div>

        <aside class="rounded-3xl bg-forest p-6 text-white shadow-sm sm:p-8">
          <p class="text-xs font-bold uppercase tracking-[.18em] text-white/65">Plan que vas a renovar</p>
          @if (selectedPlan(); as plan) {
            <h2 class="mt-3 text-2xl font-extrabold">{{ plan.name }}</h2>
            <p class="mt-5 text-4xl font-extrabold">{{ displayPrice() }}</p>
            <p class="mt-1 text-sm text-white/70">cada {{ plan.period_days }} días</p>
            <div class="my-6 border-t border-white/15"></div>
            <p class="text-sm leading-6 text-white/80">El plan se identifica desde tu cuenta; el precio se obtiene de la API y no del navegador.</p>
            <p class="mt-6 text-xs leading-5 text-white/55">Proveedor: Pablo Egüen Sariego · eguenutricion&#64;gmail.com</p>
          } @else {
            <p class="mt-4 text-sm leading-6 text-white/80">Inicia sesión para consultar el plan y el precio asociado a tu cuenta.</p>
          }
        </aside>
      </div>
    </section>
    <style>.renewal-input{display:block;width:100%;border:1px solid rgb(20 26 46 / .14);border-radius:.8rem;padding:.8rem .9rem;font:inherit;font-size:.9rem;outline:none;transition:border-color .2s,box-shadow .2s}.renewal-input:focus{border-color:#0c57d6;box-shadow:0 0 0 3px rgb(12 87 214 / .12)}</style>
  `,
})
export class RenewalComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);

  readonly planKey = this.route.snapshot.queryParamMap.get('plan') ?? 'mensual';
  readonly loadingPlans = signal(true);
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly plans = signal<PublicPlan[]>([]);
  readonly selectedPlan = signal<PublicPlan | null>(null);
  readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    renewalConsent: [false, Validators.requiredTrue],
  });

  ngOnInit(): void {
    this.http.get<PublicPlan[] | { plans: PublicPlan[] }>(`${API}/payments/plans`).subscribe({
      next: (response) => {
        const plans = Array.isArray(response) ? response : response.plans;
        this.plans.set(plans ?? []);
        const requested = plans?.find((plan) =>
          plan.code === this.planKey ||
          plan.id === this.planKey ||
          (this.planKey === 'mensual' && plan.period_days === 30) ||
          (this.planKey === 'semestral' && plan.period_days === 180),
        );
        this.selectedPlan.set(requested ?? null);
        this.loadingPlans.set(false);
      },
      error: () => {
        this.error.set('No hemos podido cargar los planes. Inténtalo de nuevo más tarde.');
        this.loadingPlans.set(false);
      },
    });
  }

  displayPrice(): string {
    const plan = this.selectedPlan();
    if (!plan) return '';
    const amount = Number(plan.user_price ?? 0);
    return Number.isFinite(amount)
      ? new Intl.NumberFormat('es-ES', { style: 'currency', currency: plan.currency || 'EUR' }).format(amount)
      : '';
  }

  submit(): void {
    this.error.set('');
    if (this.form.invalid || !this.selectedPlan()) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting.set(true);
    const values = this.form.getRawValue();
    this.http.post<LoginResponse>(`${API}/auth/login`, {
      username: values.username,
      password: values.password,
    }).subscribe({
      next: (login) => {
        const enteredEmail = (values.email ?? '').trim().toLowerCase();
        const accountEmail = (login.user?.email ?? '').trim().toLowerCase();
        if (!login.token || !accountEmail || accountEmail !== enteredEmail) {
          this.fail('No hemos podido validar la cuenta. Comprueba tus datos e inténtalo de nuevo.');
          return;
        }
        this.loadSubscriptionAndPay(login.token);
      },
      error: () => this.fail('No hemos podido validar la cuenta. Comprueba tus datos e inténtalo de nuevo.'),
    });
  }

  private loadSubscriptionAndPay(token: string): void {
    const headers = new HttpHeaders({ Authorization: `Bearer ${token}` });
    this.http.get<SubscriptionResponse>(`${API}/payments/subscription`, { headers }).subscribe({
      next: (subscription) => {
        const plan = this.plans().find((item) => item.id === subscription.subscriptionPlanId);
        if (!plan) {
          this.fail('No encontramos un plan renovable asociado a esa cuenta. Contacta con soporte.');
          return;
        }
        this.selectedPlan.set(plan);
        const periodEnd = subscription.currentPeriodEnd ? Date.parse(subscription.currentPeriodEnd) : 0;
        if (periodEnd > Date.now()) {
          this.fail(`Tu suscripción sigue activa hasta ${new Date(periodEnd).toLocaleDateString('es-ES')}.`);
          return;
        }
        this.createPayment(token, plan.id);
      },
      error: () => this.fail('No hemos podido consultar tu suscripción. Comprueba tus datos e inténtalo de nuevo.'),
    });
  }

  private createPayment(token: string, planId: string): void {
    const headers = new HttpHeaders({ Authorization: `Bearer ${token}` });
    this.http.post<RedsysForm>(`${API}/payments/redsys`, {
      planId,
      autoRenewConsent: true,
      termsVersion: TERMS_VERSION,
    }, { headers }).subscribe({
      next: (payment) => {
        const fields = [payment.action, payment.signatureVersion, payment.merchantParameters, payment.signature];
        if (fields.some((field) => !field)) {
          this.fail('No hemos podido preparar el pago. Inténtalo de nuevo.');
          return;
        }
        sessionStorage.setItem('nutrepe.checkoutToken', token);
        this.redirectToRedsys(payment);
      },
      error: (error: HttpErrorResponse) => {
        const apiMessage = error.error?.error;
        this.fail(typeof apiMessage === 'string'
          ? apiMessage
          : 'No hemos podido preparar la renovación. Inténtalo de nuevo.');
      },
    });
  }

  private redirectToRedsys(payment: RedsysForm): void {
    const form = document.createElement('form');
    form.method = 'POST';
    form.action = payment.action!;
    const fields = {
      Ds_SignatureVersion: payment.signatureVersion!,
      Ds_MerchantParameters: payment.merchantParameters!,
      Ds_Signature: payment.signature!,
    };
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
  }

  private fail(message: string): void {
    this.error.set(message);
    this.submitting.set(false);
  }
}
