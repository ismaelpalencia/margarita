import { Component, signal } from '@angular/core';

interface DashboardResponse {
  user: { name: string; role: string };
  activeNumber: { displayName: string | null; phoneNumber: string } | null;
  dashboard: {
    stats: {
      openConversations: number;
      unassignedConversations: number;
      assignedConversations: number;
      inProgressConversations: number;
    };
    agents: { available: number; busy: number; break: number; offline: number };
  };
  unassignedCount: number;
  handoffCount: number;
  subscription: null | { plan: string; status: string; periodEndsAt: string | null; trialEndsAt: string | null; graceEndsAt: string | null; cancelAtPeriodEnd: boolean; billingProvider: string | null; maxUsers: number; maxNumbers: number; aiRepliesLimit: number; templateMessagesLimit: number; campaignRecipientsLimit: number; callMinutesLimit: number; callsEnabled: boolean; campaignsEnabled: boolean; advancedReportsEnabled: boolean; pendingPlan: string | null; pendingPlanEffectiveAt: string | null };
  activeUsers: number;
  activeNumbers: number;
  aiUsage: { replyCount: number; limit: number };
  planUsage: { templateMessageCount: number; campaignRecipientCount: number };
  callUsage: null | { limitMinutes: number; remainingSeconds: number | null };
}

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  template: `
    @if (loading()) {
      <div class="loading"><span class="spinner"></span>Cargando el panel…</div>
    } @else if (error()) {
      <section class="error-card" role="alert">
        <span class="error-mark">!</span>
        <div><h1>No pudimos cargar el panel</h1><p>{{ error() }}</p><a href="/panel/login">Volver a iniciar sesión</a></div>
      </section>
    } @else if (data(); as model) {
      <div class="intro">
        <div><p class="eyebrow">{{ model.activeNumber ? 'RESUMEN DE LA LÍNEA' : 'RESUMEN GENERAL' }}</p><h1>Hola, {{ firstName(model.user.name) }}</h1><p class="subtitle">Este es el estado actual de tu operación.</p></div>
        @if (model.activeNumber) { <div class="number-chip"><span class="phone-icon">◎</span><span><small>LÍNEA EN CONTEXTO</small><strong>{{ model.activeNumber.displayName || model.activeNumber.phoneNumber }}</strong></span></div> }
      </div>

      @if (model.unassignedCount > 0) {
        <a class="alert-banner" href="/panel/admin/conversations?assigned=unassigned"><span class="alert-symbol">!</span><span><strong>{{ model.unassignedCount }} conversaciones necesitan asignación</strong><small>Hay conversaciones abiertas que todavía no tienen agente.</small></span><span class="alert-action">Revisar <b>→</b></span></a>
      }

      <section class="metric-grid" aria-label="Resumen de conversaciones">
        <article class="metric-card"><div class="metric-heading"><span>Conversaciones abiertas</span><span class="metric-icon mint">◷</span></div><strong>{{ model.dashboard.stats.openConversations }}</strong><small>En la línea seleccionada</small></article>
        <article class="metric-card"><div class="metric-heading"><span>Sin asignar</span><span class="metric-icon amber">↗</span></div><strong>{{ model.dashboard.stats.unassignedConversations }}</strong><small>Esperando a un agente</small></article>
        <article class="metric-card"><div class="metric-heading"><span>En atención</span><span class="metric-icon blue">◎</span></div><strong>{{ model.dashboard.stats.inProgressConversations }}</strong><small>Con respuesta en curso</small></article>
        <article class="metric-card"><div class="metric-heading"><span>Entregadas por IA</span><span class="metric-icon violet">✳</span></div><strong>{{ model.handoffCount }}</strong><small>Requieren atención humana</small></article>
      </section>

      @if (model.subscription; as plan) {
        <section class="plan-summary" aria-labelledby="plan-summary-title">
          <div class="plan-summary-main">
            <div class="plan-summary-mark" aria-hidden="true">✦</div>
            <div><p class="plan-eyebrow">TU PLAN ACTUAL</p><h2 id="plan-summary-title">{{ planName(plan.plan) }}</h2><span class="plan-state" [class.plan-state-warning]="planStatus(plan.status, plan.periodEndsAt, plan.graceEndsAt, plan.trialEndsAt) !== 'Activo'">{{ planStatus(plan.status, plan.periodEndsAt, plan.graceEndsAt, plan.trialEndsAt) }}</span></div>
          </div>
          <div class="plan-summary-usage">
            <span><small>{{ plan.status === 'TRIALING' ? 'Prueba hasta' : 'Vigencia hasta' }}</small><strong>{{ plan.status === 'TRIALING' && plan.trialEndsAt ? formatDate(plan.trialEndsAt) : plan.periodEndsAt ? formatDate(plan.periodEndsAt) : 'Pendiente de activación' }}</strong></span>
            <span><small>Usuarios</small><strong>{{ model.activeUsers }} / {{ plan.maxUsers }}</strong></span>
            <span><small>Números</small><strong>{{ model.activeNumbers }} / {{ (plan.plan === 'PRO' && !plan.pendingPlan) ? 'Sin límite' : plan.maxNumbers }}</strong></span>
            <span><small>Respuestas IA este mes</small><strong>{{ model.aiUsage.replyCount }} / {{ model.aiUsage.limit || 'Sin límite configurado' }}</strong></span>
            <span><small>Plantillas individuales este mes</small><strong>{{ model.planUsage.templateMessageCount }} / {{ plan.templateMessagesLimit }}</strong></span>
            @if (plan.campaignsEnabled) { <span><small>Destinatarios de campañas este mes</small><strong>{{ model.planUsage.campaignRecipientCount }} / {{ plan.campaignRecipientsLimit }}</strong></span> }
          </div>
          @if (plan.pendingPlan && plan.pendingPlanEffectiveAt) {
            <div class="plan-renewal-notice" role="status"><strong>Cambio de plan programado</strong><span>{{ plan.pendingPlan }} entra en vigor el {{ formatDate(plan.pendingPlanEffectiveAt) }}.</span></div>
          }
          @if (model.user.role === 'ADMIN' && billingReminder(plan); as reminder) {
            <div class="plan-renewal-notice" role="status"><strong>{{ reminder.title }}</strong><span>{{ reminder.message }}</span>@if (model.user.role === 'ADMIN') { <a href="/panel/admin/system">Administrar plan →</a> }</div>
          }
          @if (planNotice(plan.status, plan.periodEndsAt, plan.graceEndsAt, plan.billingProvider); as notice) {
            <div class="plan-renewal-notice" [class.plan-renewal-notice-danger]="notice.kind === 'danger'" role="status">
              <strong>{{ notice.title }}</strong><span>{{ notice.message }}</span>
            </div>
          }
          <div class="plan-summary-footer"><div class="plan-features"><span>{{ plan.campaignsEnabled ? 'Campañas incluidas' : 'Sin campañas' }}</span><span>{{ plan.callsEnabled ? 'Llamadas incluidas' : 'Sin llamadas' }}</span><span>{{ plan.advancedReportsEnabled ? 'Reportes avanzados' : 'Reportes básicos' }}</span></div><a href="/panel/admin/system">Ver detalles del plan <b aria-hidden="true">→</b></a></div>
          @if (plan.callsEnabled && model.callUsage; as calls) {
            <p class="plan-call-usage">Minutos de llamada este mes: {{ callMinutesUsed(calls) }}{{ calls.limitMinutes > 0 ? ' / ' + calls.limitMinutes : ' · bolsa sin límite configurado' }}</p>
          }
        </section>
      }

      <section class="lower-grid">
        <article class="panel-card"><div class="panel-heading"><div><h2>Equipo de atención</h2><p>Disponibilidad actual de los agentes</p></div><a href="/panel/admin/users">Ver equipo <b>→</b></a></div>
          <div class="agent-grid"><div><span class="status-dot available"></span><strong>{{ model.dashboard.agents.available }}</strong><small>Disponibles</small></div><div><span class="status-dot busy"></span><strong>{{ model.dashboard.agents.busy }}</strong><small>Ocupados</small></div><div><span class="status-dot resting"></span><strong>{{ model.dashboard.agents.break }}</strong><small>En descanso</small></div><div><span class="status-dot offline"></span><strong>{{ model.dashboard.agents.offline }}</strong><small>Desconectados</small></div></div>
        </article>
        <article class="panel-card next-card"><div class="next-icon">✦</div><h2>Tu operación, en un solo lugar</h2><p>Gestiona conversaciones, contactos y campañas desde el menú lateral.</p><a href="/panel/admin/conversations">Ir a conversaciones <b>→</b></a></article>
      </section>
      <p class="updated-note">Los indicadores se actualizan al cargar el panel.</p>
    }
  `,
  styleUrl: './dashboard.page.css',
})
export class DashboardPage {
  protected readonly data = signal<DashboardResponse | null>(null);
  protected readonly error = signal('');
  protected readonly loading = signal(true);

  constructor() {
    void fetch('/admin/dashboard/data', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error('Tu sesión no permite consultar estos datos.');
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) throw new Error('La sesión venció. Inicia sesión para continuar.');
        this.data.set(await response.json() as DashboardResponse);
      })
      .catch((reason: unknown) => this.error.set(reason instanceof Error ? reason.message : 'Error inesperado.'))
      .finally(() => this.loading.set(false));
  }

  protected firstName(name: string): string {
    return name.trim().split(/\s+/)[0] || 'bienvenida';
  }

  protected planName(plan: string): string {
    return plan === 'PRO' ? 'Pro' : plan === 'NEGOCIO' ? 'Negocio' : plan === 'AUTOSERVICIO' ? 'Autoservicio' : 'Sin plan asignado';
  }

  protected planStatus(status: string, periodEndsAt: string | null, graceEndsAt: string | null, trialEndsAt: string | null): string {
    const now = Date.now();
    if (status === 'TRIALING' && trialEndsAt && new Date(trialEndsAt).getTime() < now) return 'Prueba vencida';
    if (status === 'ACTIVE' && periodEndsAt && new Date(periodEndsAt).getTime() < now) return 'Vigencia vencida';
    if (status === 'GRACE_PERIOD' && (!graceEndsAt || new Date(graceEndsAt).getTime() < now)) return 'Gracia vencida';
    return status === 'TRIALING' ? 'Prueba activa' : status === 'ACTIVE' ? 'Activo' : status === 'GRACE_PERIOD' ? 'En periodo de gracia' : status === 'SUSPENDED' ? 'Suspendido' : status === 'CANCELLED' ? 'Cancelado' : 'Pendiente de pago';
  }

  protected formatDate(value: string): string {
    return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone: 'America/Mexico_City' }).format(new Date(value));
  }

  protected callMinutesUsed(usage: NonNullable<DashboardResponse['callUsage']>): string {
    if (usage.limitMinutes <= 0 || usage.remainingSeconds === null) return '—';
    const usedSeconds = Math.max(0, usage.limitMinutes * 60 - usage.remainingSeconds);
    return (usedSeconds / 60).toLocaleString('es-MX', { maximumFractionDigits: 1 });
  }

  protected planNotice(status: string, periodEndsAt: string | null, graceEndsAt: string | null, billingProvider: string | null): { kind: 'warning' | 'danger'; title: string; message: string } | null {
    const now = Date.now();
    if (billingProvider === 'STRIPE' && status === 'ACTIVE') return null;
    if (status === 'GRACE_PERIOD' && !graceEndsAt) return {
      kind: 'danger', title: 'El periodo de gracia no tiene vigencia',
      message: 'Contacta al proveedor para revisar el estado de tu plan.'
    };
    if (status === 'GRACE_PERIOD' && graceEndsAt) {
      const remainingDays = Math.ceil((new Date(graceEndsAt).getTime() - now) / 86_400_000);
      if (remainingDays <= 7) return {
        kind: remainingDays <= 0 ? 'danger' : 'warning',
        title: remainingDays <= 0 ? 'El periodo de gracia terminó' : `El periodo de gracia termina en ${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}`,
        message: 'Solicita la renovación para evitar que se interrumpan las funciones incluidas en el plan.'
      };
    }
    if (status === 'ACTIVE' && periodEndsAt) {
      const remainingDays = Math.ceil((new Date(periodEndsAt).getTime() - now) / 86_400_000);
      if (remainingDays <= 7) return {
        kind: remainingDays <= 0 ? 'danger' : 'warning',
        title: remainingDays <= 0 ? 'La vigencia del plan terminó' : `El plan vence en ${remainingDays} ${remainingDays === 1 ? 'día' : 'días'}`,
        message: 'Solicita la renovación antes del vencimiento para mantener las funciones incluidas.'
      };
    }
    return null;
  }

  protected billingReminder(plan: NonNullable<DashboardResponse['subscription']>): { title: string; message: string } | null {
    if (plan.billingProvider !== 'STRIPE') return null;
    const end = plan.status === 'TRIALING' ? plan.trialEndsAt : plan.periodEndsAt;
    if (!end) return null;
    const days = Math.ceil((new Date(end).getTime() - Date.now()) / 86_400_000);
    if (days < 0 || days > 6) return null;
    if (plan.status === 'TRIALING') return { title: 'Tu prueba termina pronto', message: `Finaliza el ${this.formatDate(end)}. Stripe intentará cobrar el plan elegido; puedes cancelar antes desde Administrar plan.` };
    if (plan.cancelAtPeriodEnd) return { title: 'El plan no se renovará', message: `El envío quedará pausado al terminar la vigencia el ${this.formatDate(end)}; podrás seguir consultando el historial.` };
    if (plan.status === 'ACTIVE') return { title: 'Próxima renovación', message: `El plan se renueva el ${this.formatDate(end)}. Revisa los datos de pago desde Administrar plan.` };
    return null;
  }
}
