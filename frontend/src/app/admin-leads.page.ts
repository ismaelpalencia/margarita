import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmDialogService } from './ui/confirm-dialog.service';

interface LeadRow { id: string; contactId: string | null; conversationId: string | null; name: string | null; phone: string | null; email: string | null; interest: string | null; notes: string | null; fields: Record<string, unknown> | null; source: string; status: string; webhookSentAt: string | null; webhookFailedAt: string | null; webhookAttempts: number; createdAt: string }
interface LeadContact { id: string; profileName: string | null; customName: string | null; phone: string; conversationId: string | null; hasLead: boolean }
interface LeadMetrics { from: string; to: string; timezone: string; rangeNotice: string; newLeads: number; incomingMessages: number; adLeads: number; postLeads: number; unattributedLeads: number; daily: Array<{ date: string; label: string; count: number; barPercent: number }>; keywords: Array<{ label: string; count: number }>; ads: Array<{ label: string; id: string | null; count: number }> }
interface LeadsData { leads: LeadRow[]; statuses: string[]; currentStatus: string; scope: 'number' | 'unassigned'; activeNumber: { id: string; displayName: string | null; phoneNumber: string } | null; unassignedLeadCount: number; metrics: LeadMetrics | null; settings: { leadsEnabled: boolean; leadWebhookUrl: string; hasWebhookSecret: boolean; leadSheetsWebhookUrl: string; hasSheetsSecret: boolean }; contacts: LeadContact[]; csvColumns: string[] }
const csvLabels: Record<string, string> = { nombre: 'Nombre', telefono: 'Teléfono', email: 'Correo', interes: 'Interés', notas: 'Comentarios', origen: 'Origen', estado: 'Estado', creado: 'Creado', id: 'ID' };
type LeadColumn = 'name' | 'phone' | 'email' | 'interest' | 'notes' | 'fields' | 'status' | 'webhook';
const leadColumns: Array<{ key: LeadColumn; label: string }> = [
  { key: 'name', label: 'Nombre' }, { key: 'phone', label: 'Teléfono' },
  { key: 'email', label: 'Correo' }, { key: 'interest', label: 'Interés' },
  { key: 'notes', label: 'Comentarios' }, { key: 'fields', label: 'Datos del flujo' },
  { key: 'status', label: 'Estado' }, { key: 'webhook', label: 'Webhook' },
];
const leadColumnsStorageKey = 'margarita-leads-columns';
type LeadColumnVisibility = Record<LeadColumn, boolean>;
const defaultLeadColumnVisibility: LeadColumnVisibility = {
  name: true, phone: true, email: true, interest: true, notes: true, fields: true, status: true, webhook: true,
};

@Component({
  selector: 'app-admin-leads-page', standalone: true, imports: [RouterLink],
  template: `
    @if (loading()) { <p class="leads-loading">Cargando leads…</p> }
    @else if (error()) { <p class="leads-notice error" role="alert">{{ error() }}</p> }
    @else if (data(); as model) {
      <header class="leads-heading"><div><p>OPERACIÓN</p><h1>Leads</h1><span>Contactos capturados con nombre y teléfono; correo, interés y datos del flujo son opcionales. Los datos sensibles se guardan cifrados.</span><small class="leads-number-scope">{{ model.scope === 'unassigned' ? 'Leads históricos sin número asignado' : model.activeNumber ? 'Número activo: ' + (model.activeNumber.displayName || model.activeNumber.phoneNumber) : 'Vista general: no hay número configurado' }}</small></div><div class="leads-header-actions"><a class="capture-page-link" routerLink="/panel/admin/leads/capture-page">Configurar formulario</a>
        <details><summary>Columnas</summary><form class="lead-columns-form" aria-label="Columnas visibles"><b>Columnas de la tabla</b>@for (column of leadColumns; track column.key) { <label class="lead-column-option"><input type="checkbox" [checked]="leadColumnVisible(column.key)" (change)="toggleLeadColumn(column.key, $event)"> {{ column.label }}</label> }<small>Acciones siempre visible.</small></form></details>
        <details><summary>Exportar CSV</summary><form [action]="exportAction(model)" method="get"><b>Columnas</b><div class="csv-options">@for (column of model.csvColumns; track column) { <label><input type="checkbox" name="columns" [value]="column" [checked]="column !== 'id'"> {{ csvLabel(column) }}</label> }</div><label class="csv-fields"><input type="checkbox" name="fields" value="1"> Incluir campos capturados por el flujo (dato_*)</label><button>Descargar CSV</button></form></details>
        <details><summary class="delete-all-summary">{{ model.scope === 'unassigned' ? 'Borrar sin número' : model.activeNumber ? 'Borrar de este número' : 'Borrar todos' }}</summary><form action="/admin/leads/delete-all" method="post" (submit)="confirmDeleteAll($event)"><input type="hidden" name="scope" [value]="model.scope"><b>{{ model.scope === 'unassigned' ? 'Borrar leads sin número asignado' : model.activeNumber ? 'Borrar todos los leads de este número' : 'Borrar todos los leads del workspace' }}</b><p>Se conservan contactos y conversaciones. Las filas ya escritas en Google Sheets no se borran.</p><label>Escribe BORRAR para confirmar<input name="confirm" required autocomplete="off"></label><button>{{ model.scope === 'unassigned' ? 'Borrar leads sin número' : model.activeNumber ? 'Borrar leads de este número' : 'Borrar todos los leads' }}</button></form></details>
      </div></header>
      @if (notice()) { <p class="leads-notice" role="status">{{ notice() }}</p> }
      @if (model.metrics; as metrics) {
        <section class="lead-acquisition" aria-labelledby="lead-acquisition-title">
          <header class="lead-acquisition-heading"><div><p class="lead-acquisition-kicker">ADQUISICIÓN</p><h2 id="lead-acquisition-title">Conversaciones nuevas por WhatsApp</h2><p>Cuenta el primer mensaje entrante de cada contacto en este número. No equivale a un registro de lead: la tabla de abajo contiene datos capturados por correo, flujo o alta manual.</p></div><form class="lead-period" method="get" action="/panel/admin/leads"><input type="hidden" name="status" [value]="model.currentStatus"><label>Desde<input type="date" name="from" [value]="metrics.from" required></label><label>Hasta<input type="date" name="to" [value]="metrics.to" required></label><button>Aplicar</button></form></header>
          @if (metrics.rangeNotice) { <p class="lead-metrics-notice" role="status">{{ metrics.rangeNotice }}</p> }
          <div class="lead-metric-cards"><article class="lead-metric-card lead-metric-primary"><span>Conversaciones nuevas</span><strong>{{ number(metrics.newLeads) }}</strong><small>primer contacto · número activo</small></article><article class="lead-metric-card"><span>Mensajes entrantes</span><strong>{{ number(metrics.incomingMessages) }}</strong><small>incluye mensajes de seguimiento</small></article><article class="lead-metric-card"><span>Desde anuncios de Meta</span><strong>{{ number(metrics.adLeads) }}</strong><small>atribución confirmada por webhook</small></article><article class="lead-metric-card"><span>Sin atribución de anuncio</span><strong>{{ number(metrics.unattributedLeads) }}</strong><small>{{ number(metrics.postLeads) }} desde publicaciones de Meta</small></article></div>
          <div class="lead-metric-breakdowns"><section class="lead-metric-panel"><h3>Conversaciones por día</h3><ul class="lead-daily-list">@for (day of metrics.daily; track day.date) { <li><span>{{ day.label }}</span><div class="lead-daily-track" role="progressbar" [attr.aria-label]="'Conversaciones nuevas del ' + day.label" [attr.aria-valuenow]="day.count" aria-valuemin="0" [attr.aria-valuemax]="metrics.newLeads || 1"><i [style.width.%]="day.barPercent"></i></div><b>{{ day.count }}</b></li> }</ul></section><section class="lead-metric-panel"><h3>Palabra inicial</h3>@if (metrics.keywords.length) { <ul class="lead-rank-list">@for (item of metrics.keywords; track item.label) { <li><span>{{ item.label }}</span><b>{{ item.count }}</b></li> }</ul> } @else { <p class="lead-metric-empty">Aún no hay conversaciones nuevas en este periodo.</p> }</section><section class="lead-metric-panel"><h3>Anuncios que iniciaron chats</h3>@if (metrics.ads.length) { <ul class="lead-rank-list">@for (ad of metrics.ads; track ad.id || ad.label) { <li><span [title]="ad.id || ''">{{ ad.label }}</span><b>{{ ad.count }}</b></li> }</ul> } @else { <p class="lead-metric-empty">Meta no reportó referencias de anuncios para estas conversaciones.</p> }</section></div>
          <p class="lead-metric-footnote">El origen del anuncio solo se muestra cuando Meta lo incluye en el primer mensaje. Un texto como COMPRA, por sí solo, no confirma que el lead venga de un anuncio. El reporte usa la zona horaria del negocio.</p>
        </section>
      }
      <details class="leads-progressive"><summary><span><strong>Configuración de captura</strong><small>Webhook, Google Sheets y activación automática</small></span><span class="leads-disclosure" aria-hidden="true">⌄</span></summary><section class="leads-card"><form action="/admin/leads/settings" method="post" class="leads-settings"><label class="lead-check"><input type="checkbox" name="leadsEnabled" value="true" [checked]="model.settings.leadsEnabled"><span><b>Activar captura de leads</b><small>Cuando un mensaje incluye un correo, se crea el lead automáticamente.</small></span></label><label>URL del webhook (opcional)<input name="leadWebhookUrl" [value]="model.settings.leadWebhookUrl" placeholder="https://tu-crm.com/webhooks/leads"></label><label>Secreto de firma (opcional)<input type="password" name="leadWebhookSecret" autocomplete="new-password" [placeholder]="model.settings.hasWebhookSecret ? 'Ya configurado; vacío para conservar' : 'Opcional'"><small>Se envía la cabecera x-margarita-signature con HMAC-SHA256.</small></label><div class="sheets-config"><b>Google Sheets (opcional)</b><p>Pega la URL del Web App de Google Apps Script. Cada lead nuevo se agrega como una fila.</p><label>URL del Web App<input name="leadSheetsWebhookUrl" [value]="model.settings.leadSheetsWebhookUrl" placeholder="https://script.google.com/macros/s/.../exec"></label><label>Secreto de la hoja<input type="password" name="leadSheetsWebhookSecret" autocomplete="new-password" [placeholder]="model.settings.hasSheetsSecret ? 'Ya configurado; vacío para conservar' : 'Opcional'"></label></div><button>Guardar configuración</button></form></section></details>
      <details class="leads-progressive"><summary><span><strong>Agregar lead</strong><small>Captura manual o desde un contacto</small></span><span class="leads-disclosure" aria-hidden="true">⌄</span></summary><section class="leads-card"><form action="/admin/leads" method="post" class="lead-create"><label class="contact-select">Desde un contacto del chat<select name="contactId" (change)="selectContact($event)"><option value="">— Escribir datos manualmente —</option>@for (contact of model.contacts; track contact.id) { <option [value]="contact.id" [disabled]="contact.hasLead">{{ contact.customName || contact.profileName || contact.phone }} · {{ contact.phone }}{{ contact.hasLead ? ' (ya tiene lead)' : '' }}</option> }</select><small>Elige un contacto con conversación para evitar capturarlo de nuevo.</small></label><label>Nombre<input name="name" required [value]="createName()" (input)="createName.set(value($event))" placeholder="Nombre"></label><label>Teléfono<input name="phone" required [value]="createPhone()" (input)="createPhone.set(value($event))" placeholder="Teléfono"></label><label>Correo<input type="email" name="email" placeholder="Opcional"></label><label>Interés<input name="interest" placeholder="Interés"></label><label class="lead-notes">Comentarios<textarea name="notes" rows="3" maxlength="4000" placeholder="Qué dijo, qué necesita, mejor horario…"></textarea></label><button>Guardar lead</button></form></section></details>
      <section class="leads-card lead-table-card">
        <nav class="lead-status-filter"><a [href]="statusHref(model, 'ALL')" [class.selected]="model.currentStatus === 'ALL'">Todos</a>@for (status of model.statuses; track status) { <a [href]="statusHref(model, status)" [class.selected]="model.currentStatus === status">{{ status }}</a> }@if (model.unassignedLeadCount > 0) { <a [href]="model.scope === 'unassigned' ? '/panel/admin/leads' : '/panel/admin/leads?scope=unassigned'" [class.selected]="model.scope === 'unassigned'">{{ model.scope === 'unassigned' ? 'Volver al número' : 'Sin número asignado · ' + model.unassignedLeadCount }}</a> }</nav>
        <div class="leads-table-wrap"><table><thead><tr>
          @for (column of leadColumns; track column.key) { <th [attr.data-lead-column]="column.key" [hidden]="!leadColumnVisible(column.key)">{{ column.label }}</th> }
          <th data-lead-column="actions">Acciones</th>
        </tr></thead><tbody>
          @for (lead of model.leads; track lead.id) { <tr>
            <td data-lead-column="name" [hidden]="!leadColumnVisible('name')">{{ lead.name || '—' }}</td>
            <td data-lead-column="phone" [hidden]="!leadColumnVisible('phone')">{{ lead.phone || '—' }}</td>
            <td data-lead-column="email" [hidden]="!leadColumnVisible('email')">{{ lead.email || '—' }}</td>
            <td data-lead-column="interest" [hidden]="!leadColumnVisible('interest')">{{ lead.interest || '—' }}</td>
            <td data-lead-column="notes" [hidden]="!leadColumnVisible('notes')" class="lead-notes-cell" [title]="lead.notes || ''">{{ lead.notes || '—' }}</td>
            <td data-lead-column="fields" [hidden]="!leadColumnVisible('fields')">@if (lead.fields && Object.keys(lead.fields).length) { <details><summary>Ver datos</summary><div class="lead-fields">@for (entry of entries(lead.fields); track entry[0]) { <p><b>{{ entry[0] }}:</b> {{ pretty(entry[1]) }}</p> }</div></details> } @else { — }</td>
            <td data-lead-column="status" [hidden]="!leadColumnVisible('status')"><form [action]="'/admin/leads/' + lead.id + '/status'" method="post" class="status-form"><input type="hidden" name="scope" [value]="model.scope"><select name="status">@for (status of model.statuses; track status) { <option [value]="status" [selected]="lead.status === status">{{ status }}</option> }</select><button>Guardar</button></form></td>
            <td data-lead-column="webhook" [hidden]="!leadColumnVisible('webhook')" [class.webhook-failed]="!!lead.webhookFailedAt" [class.webhook-sent]="!!lead.webhookSentAt">{{ lead.webhookFailedAt ? 'Falló' : lead.webhookSentAt ? 'Entregado' : 'Pendiente' }}</td>
            <td data-lead-column="actions"><div class="lead-actions">@if (lead.webhookFailedAt) { <form [action]="'/admin/leads/' + lead.id + '/retry'" method="post"><input type="hidden" name="scope" [value]="model.scope"><button class="retry-button">Reintentar</button></form> }<form [action]="'/admin/leads/' + lead.id + '/delete'" method="post" (submit)="confirmDelete($event)"><input type="hidden" name="scope" [value]="model.scope"><button class="remove-button">Eliminar</button></form></div></td>
          </tr> } @empty { <tr><td [attr.colspan]="visibleLeadColumnCount() + 1" class="leads-empty">Sin leads todavía.</td></tr> }
        </tbody></table></div>
      </section>
    }
  `,
  styleUrl: './admin-leads.page.css'
})
export class AdminLeadsPage {
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly Object = Object;
  protected readonly leadColumns = leadColumns;
  protected readonly columnVisibility = signal<LeadColumnVisibility>(this.readLeadColumnVisibility());
  protected readonly data = signal<LeadsData | null>(null); protected readonly loading = signal(true); protected readonly error = signal(''); protected readonly notice = signal(''); protected readonly createName = signal(''); protected readonly createPhone = signal('');
  constructor() { void this.load(); }
  protected leadColumnVisible(column: LeadColumn): boolean { return this.columnVisibility()[column]; }
  protected visibleLeadColumnCount(): number { return leadColumns.filter(({ key }) => this.leadColumnVisible(key)).length; }
  protected toggleLeadColumn(column: LeadColumn, event: Event): void {
    const visible = (event.target as HTMLInputElement).checked;
    const next = { ...this.columnVisibility(), [column]: visible };
    this.columnVisibility.set(next);
    try { localStorage.setItem(leadColumnsStorageKey, JSON.stringify(next)); } catch { /* La selección funciona hasta cerrar esta página. */ }
  }
  private readLeadColumnVisibility(): LeadColumnVisibility {
    try {
      const saved = localStorage.getItem(leadColumnsStorageKey);
      if (!saved) return { ...defaultLeadColumnVisibility };
      const parsed = JSON.parse(saved) as Partial<LeadColumnVisibility>;
      return Object.fromEntries(leadColumns.map(({ key }) => [key, typeof parsed[key] === 'boolean' ? parsed[key] : true])) as LeadColumnVisibility;
    } catch { return { ...defaultLeadColumnVisibility }; }
  }
  protected csvLabel(column: string): string { return csvLabels[column] || column; }
  protected number(value: number): string { return new Intl.NumberFormat('es-MX').format(value); }
  protected statusHref(model: LeadsData, status: string): string { const query = new URLSearchParams(); if (status !== 'ALL') query.set('status', status); if (model.scope === 'unassigned') query.set('scope', 'unassigned'); if (model.metrics) { query.set('from', model.metrics.from); query.set('to', model.metrics.to); } const suffix = query.toString(); return `/panel/admin/leads${suffix ? `?${suffix}` : ''}`; }
  protected exportAction(model: LeadsData): string { return model.scope === 'unassigned' ? '/admin/leads/export?scope=unassigned' : '/admin/leads/export'; }
  protected entries(value: Record<string, unknown>): Array<[string, unknown]> { return Object.entries(value); }
  protected pretty(value: unknown): string { if (typeof value === 'string') return value; try { return JSON.stringify(value); } catch { return String(value); } }
  protected value(event: Event): string { return (event.target as HTMLInputElement).value; }
  protected selectContact(event: Event): void { const id = (event.target as HTMLSelectElement).value; const contact = this.data()?.contacts.find((item) => item.id === id); if (contact) { this.createName.set(contact.customName || contact.profileName || contact.phone); this.createPhone.set(contact.phone); } else { this.createName.set(''); this.createPhone.set(''); } }
  protected async confirmDelete(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement | null;
    if (!form || !await this.confirmDialog.confirm({ title: 'Eliminar lead', message: 'Se eliminará este registro. El contacto y su conversación se conservan.', confirmText: 'Eliminar lead', danger: true })) return;
    HTMLFormElement.prototype.submit.call(form);
  }
  protected async confirmDeleteAll(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement | null;
    if (!form || !form.reportValidity()) return;
    const model = this.data();
    const scope = model?.scope === 'unassigned'
      ? 'los leads históricos sin número asignado'
      : model?.activeNumber
        ? `los leads del número ${model.activeNumber.displayName || model.activeNumber.phoneNumber}`
        : 'todos los leads del espacio';
    if (!await this.confirmDialog.confirm({ title: 'Eliminar leads', message: `Se eliminarán ${scope}. Los contactos, las conversaciones y las filas que ya llegaron a Google Sheets se conservan.`, confirmText: 'Eliminar leads', danger: true })) return;
    HTMLFormElement.prototype.submit.call(form);
  }
  private async load(): Promise<void> { try { const query = new URLSearchParams(window.location.search); const status = query.get('status'); const scope = query.get('scope'); const from = query.get('from'); const to = query.get('to'); const params = new URLSearchParams(); if (status) params.set('status', status); if (scope === 'unassigned') params.set('scope', scope); if (from) params.set('from', from); if (to) params.set('to', to); const queryString = params.toString(); const response = await fetch(`/admin/leads${queryString ? `?${queryString}` : ''}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } }); const result = await response.json() as LeadsData; if (!response.ok) throw new Error('No se pudieron cargar los leads.'); this.data.set(result); const success = query.get('success'); const count = query.get('count'); if (success) this.notice.set(success === 'settings' ? 'Configuración de leads guardada.' : success === 'created' ? 'Lead guardado.' : success === 'status' ? 'Estado actualizado.' : success === 'retry' ? 'Reintento enviado.' : success === 'deleted_all' ? `Se eliminaron ${count || 0} leads. Los contactos y conversaciones se conservan.` : 'Lead eliminado.'); const failure = query.get('error'); if (failure) this.error.set(failure === 'name_phone' ? 'El nombre y el teléfono son obligatorios.' : failure === 'lead_exists' ? 'Ese contacto ya tiene un lead registrado.' : failure === 'contact' ? 'El contacto ya no existe.' : failure === 'delete_all_confirm' ? 'Para borrar todos los leads escribe BORRAR.' : 'No se pudo completar la acción.'); } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'Error inesperado.'); } finally { this.loading.set(false); } }
}
