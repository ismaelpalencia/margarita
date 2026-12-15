import { Component, computed, inject, signal } from '@angular/core';
import { EditableWhatsAppFlow, WhatsAppFlowBuilderComponent } from './whatsapp-flow-builder.component';
import { ConfirmDialogService } from './ui/confirm-dialog.service';
import { IconComponent } from './ui/icon.component';

interface Usage { numberId: string; service: { used: number; limit: number; remaining: number; percent: number }; utility: { used: number; cost: number }; marketing: { used: number; cost: number }; otherTemplates: number; estimatedCost: number; currency: string; alert: boolean }
interface NumberRow { id: string; whatsappAccountId: string; accountActive: boolean; displayName: string | null; phoneNumber: string; phoneNumberId: string; isActive: boolean; aiEnabled: boolean; flowsEnabled: boolean; guidedFlowsEnabled: boolean; status: string | null; qualityRating: string | null }
interface WhatsAppAccountRow { id: string; displayName: string; businessAccountId: string; apiVersion: string; isActive: boolean; numbers: Array<{ id: string; phoneNumber: string; displayName: string | null }>; maskedAccessToken: string; encryptedAtRest: boolean }
interface WhatsAppData { webhookUrl?: string; accounts?: WhatsAppAccountRow[]; selectedAccountId?: string | null; account: null | { id: string; displayName: string; businessAccountId: string; apiVersion: string; isActive: boolean; maskedAccessToken: string; maskedVerifyToken: string; encryptedAtRest: boolean }; numbers: NumberRow[]; usage: Usage[]; suggestedNumberId: string | null; error?: string }
type ProfileData = Record<string, string | string[] | undefined>;
interface NumberHealth { number?: Record<string, unknown>; numbers?: Array<Record<string, unknown>> }
interface MetaAccountHealth { account?: Record<string, unknown> | null; subscribedApps?: Array<{ id?: string; name?: string }>; accountError?: string | null; subscriptionsError?: string | null; checkedAt?: string }
interface MetaAnalytics { currency: string; pricing: { points: number; volume: number; cost: number } | null; calls: { points: number; count: number; averageDurationSeconds: number; cost: number } | null; delivery: { sent: number; delivered: number; deliveryRate: number | null; phoneNumbers: string[]; points: Array<{ start: number; end: number; sent: number; delivered: number }> } | null; pricingError?: string | null; callsError?: string | null; deliveryError?: string | null; checkedAt?: string }
interface MetaRows { data?: Array<Record<string, unknown>>; error?: string }
type WhatsAppSection = 'overview' | 'numbers' | 'flows' | 'account';

@Component({
  selector: 'app-admin-whatsapp-page', standalone: true, imports: [WhatsAppFlowBuilderComponent, IconComponent],
  template: `
    @if (loading()) { <p class="wa-loading">Cargando configuración de WhatsApp…</p> }
    @else {
      <header class="wa-heading"><p>OPERACIÓN</p><h1>Cuentas de WhatsApp</h1><span>Administra varias cuentas de WhatsApp Business y sus números. Cada número conserva su propia calidad y sus conversaciones.</span></header>
      @if (message()) { <p class="wa-alert" role="status">{{ message() }}</p> } @if (error()) { <p class="wa-alert error" role="alert">{{ error() }}</p> }
      @if (!data()?.account) {
        <section class="wa-card"><h2>Conectar tu cuenta de WhatsApp</h2><p>Asigna un nombre fácil de reconocer y captura los datos de Meta. Los tokens se guardan cifrados.</p><aside><strong>De dónde sale cada dato</strong><p><b>Business Account ID:</b> el identificador de tu cuenta de WhatsApp Business (WABA).</p><p><b>Access token:</b> token permanente de un usuario del sistema con permiso sobre la WABA.</p><p><b>Verify token:</b> una cadena que eliges y configuras igual en el webhook de Meta.</p></aside><form action="/admin/whatsapp/account" method="post" class="wa-grid"><label>Nombre para identificarla<input name="displayName" required maxlength="100" placeholder="Ventas México"></label><label>Business Account ID<input name="businessAccountId" required maxlength="40"></label><label>API Version<input name="apiVersion" value="v24.0"></label><label>Access token<input name="accessToken" required autocomplete="off"></label><label>Verify token<input name="verifyToken" required autocomplete="off"></label><button>Guardar la cuenta</button></form><p class="wa-muted">Webhook de Meta: <code>{{ data()?.webhookUrl }}</code></p></section>
      } @else {
        <div class="wa-workspace">
        <nav class="wa-sections" [class.wa-tab-transition]="tabAnimation()" aria-label="Secciones de WhatsApp">
          <button type="button" [class.active]="activeSection() === 'overview'" [attr.aria-current]="activeSection() === 'overview' ? 'page' : null" (click)="openSection('overview')"><ui-icon name="chart"/><span>Resumen</span></button>
          <button type="button" [class.active]="activeSection() === 'numbers'" [attr.aria-current]="activeSection() === 'numbers' ? 'page' : null" (click)="openSection('numbers')"><ui-icon name="phone"/><span>Números</span><small>{{ currentNumbers().length }}</small></button>
          <button type="button" [class.active]="activeSection() === 'flows'" [attr.aria-current]="activeSection() === 'flows' ? 'page' : null" (click)="openSection('flows')"><ui-icon name="template"/><span>Flows</span></button>
          <button type="button" [class.active]="activeSection() === 'account'" [attr.aria-current]="activeSection() === 'account' ? 'page' : null" (click)="openSection('account')"><ui-icon name="settings"/><span>Cuenta y webhook</span></button>
        </nav>
        <main class="wa-workspace-content">
        @if ((data()?.accounts?.length || 0) > 1) { <div class="wa-account-switch" [attr.aria-busy]="accountSwitching()"><label>WABA que administras<select [value]="pendingAccountId() || data()?.selectedAccountId || ''" [disabled]="accountSwitching()" (change)="selectAccount($event)">@for (account of data()?.accounts || []; track account.id) { <option [value]="account.id">{{ account.displayName }}{{ account.isActive ? '' : ' · Desactivada' }}</option> }</select></label><button type="button" class="secondary" [disabled]="accountSwitching() || !hasPendingAccountSelection()" (click)="applyAccountSelection()">{{ accountSwitching() ? 'Aplicando…' : 'Aplicar WABA' }}</button><span aria-live="polite">Esta selección cambia la cuenta que administras aquí. La línea activa del panel se cambia por separado en el selector de número.</span></div> }
        @if (activeSection() === 'numbers' && currentNumbers().length > 0) { <label class="wa-phone-switch">Teléfono de esta WABA<select [value]="selectedPhoneId()" aria-label="Filtrar por teléfono" (change)="selectPhone($event)"><option value="all">Todos los teléfonos de esta WABA</option>@for (number of currentNumbers(); track number.id) { <option [value]="number.id">{{ number.displayName || number.phoneNumber }} · {{ number.phoneNumber }}</option> }</select><span>Elige una línea para ver y configurar sus datos.</span></label> }
        @if (activeSection() === 'overview') {
        <div class="wa-overview-grid wa-tab-panel">
          <article class="wa-overview-card wa-account-card"><span class="wa-overview-icon"><ui-icon name="whatsapp"/></span><small>Cuenta conectada</small><strong>{{ data()?.account?.displayName }}</strong><span>ID de Meta: {{ data()?.account?.businessAccountId }}</span></article>
          <article class="wa-overview-card wa-numbers-card"><span class="wa-overview-icon"><ui-icon name="phone"/></span><small>Números de WhatsApp</small><strong>{{ currentNumbers().length }}</strong><span>Registrados actualmente en esta cuenta</span><button type="button" class="secondary" (click)="openSection('numbers')"><ui-icon name="settings"/><span>Administrar números</span><b aria-hidden="true">→</b></button></article>
          <article class="wa-overview-card wa-flows-card-link"><span class="wa-overview-icon"><ui-icon name="template"/></span><small>Flows de WhatsApp</small><strong>Formularios nativos</strong><span>Diseña, publica y administra los Flows de tu negocio</span><button type="button" class="secondary" (click)="openSection('flows')"><ui-icon name="edit"/><span>Abrir Flows</span><b aria-hidden="true">→</b></button></article>
        </div>
        <section class="wa-card wa-meta-insights wa-tab-panel"><header class="wa-card-heading"><div><span class="wa-eyebrow">ESTADO DE LA CUENTA</span><h2>Salud de Meta</h2><p>Estado de la WABA y consumo reportado por Meta. La información puede tardar en actualizarse.</p></div><button type="button" class="secondary" [disabled]="accountHealthLoading()" (click)="loadAccountHealth()">{{ accountHealthLoading() ? 'Consultando…' : 'Actualizar estado' }}</button></header>
          @if (accountHealth(); as health) { @if (health.accountError) { <p class="wa-insight-error" role="alert">No se pudo consultar el estado WABA: {{ health.accountError }}</p> } @else if (health.account) { <div class="wa-account-health"><span><small>Cuenta</small><b>{{ metaValue(health.account, 'name') }}</b></span><span><small>Estado</small><b>{{ metaValue(health.account, 'status') }}</b></span><span><small>Salud para enviar</small><b>{{ metaValue(health.account, 'health_status') }}</b></span><span><small>Verificación</small><b>{{ metaValue(health.account, 'business_verification_status') }}</b></span><span><small>Límite compartido</small><b>{{ metaValue(health.account, 'whatsapp_business_manager_messaging_limit') }}</b></span><span><small>Apps suscritas al webhook</small><b>{{ health.subscribedApps?.length || 0 }} @if (health.subscriptionsError) { · no disponible }</b></span></div>@if (health.subscribedApps?.length) { <details><summary>Ver aplicaciones suscritas</summary><ul>@for (app of health.subscribedApps; track app.id || app.name) { <li>{{ app.name || 'Aplicación' }} · {{ app.id || 'sin ID' }}</li> }</ul></details> }@if (health.subscriptionsError) { <p class="wa-insight-error" role="alert">No se pudo verificar la suscripción al webhook: {{ health.subscriptionsError }}</p> } } } @else { <button type="button" class="secondary" [disabled]="accountHealthLoading()" (click)="loadAccountHealth()">Consultar salud de la cuenta</button> }
          <div class="wa-analytics-heading"><div><strong>Analítica Meta</strong><small>Entrega, mensajes y llamadas de la WABA activa</small></div><div class="wa-periods"><button type="button" [class.selected]="analyticsDays() === 7" (click)="loadAnalytics(7)" [disabled]="analyticsLoading()">7 días</button><button type="button" [class.selected]="analyticsDays() === 30" (click)="loadAnalytics(30)" [disabled]="analyticsLoading()">30 días</button><button type="button" [class.selected]="analyticsDays() === 90" (click)="loadAnalytics(90)" [disabled]="analyticsLoading()">90 días</button></div></div>
          @if (analyticsLoading()) { <p class="wa-muted">Consultando analítica de Meta…</p> } @if (analytics(); as metrics) { <div class="wa-analytics-grid"><article><small>Mensajes reportados</small><b>{{ metrics.pricing?.volume ?? '—' }}</b><span>Costo {{ metrics.currency || '' }} {{ metrics.pricing ? metrics.pricing.cost.toFixed(2) : '—' }}</span>@if (metrics.pricingError) { <small class="wa-insight-error">{{ metrics.pricingError }}</small> }</article><article><small>Llamadas reportadas</small><b>{{ metrics.calls?.count ?? '—' }}</b><span>Duración promedio {{ formatDuration(metrics.calls?.averageDurationSeconds || 0) }} · costo {{ metrics.currency || '' }} {{ metrics.calls ? metrics.calls.cost.toFixed(2) : '—' }}</span>@if (metrics.callsError) { <small class="wa-insight-error">{{ metrics.callsError }}</small> }</article><article><small>Enviados según Meta</small>@if (metrics.delivery; as delivery) { <b>{{ delivery.sent }}</b><span>{{ delivery.delivered }} entregados @if (delivery.deliveryRate !== null) { · {{ delivery.deliveryRate }}% de entrega }</span>@if (delivery.phoneNumbers.length) { <small>Números: {{ delivery.phoneNumbers.join(', ') }}</small> } } @else { <b>—</b> } @if (metrics.deliveryError) { <small class="wa-insight-error">{{ metrics.deliveryError }}</small> }</article></div><small class="wa-muted">Las métricas de entrega son agregadas por Meta y no sustituyen el estado de cada mensaje.</small> } @if (!analytics() && !analyticsLoading()) { <button type="button" class="secondary" (click)="loadAnalytics(30)">Consultar analítica</button> }
        </section> }
        @if (activeSection() === 'flows' || flowsVisited()) { <section [hidden]="activeSection() !== 'flows'" class="wa-card wa-flows-card wa-tab-panel"><header class="wa-card-heading"><div><span class="wa-eyebrow">CREADOR DE FLOWS</span><h2>Diseña formularios para WhatsApp</h2><p>Arma las pantallas aquí. Después revisa el estado y publica cuando esté listo.</p></div><div class="wa-actions"><button type="button" class="secondary" [disabled]="metaAssetsLoading()" (click)="loadMetaAssets()">{{ metaAssetsLoading() ? 'Consultando…' : 'Actualizar lista' }}</button></div></header>
          <nav class="wa-flow-tabs" role="tablist" aria-label="Diseño y biblioteca de Flows">
            <button id="wa-flow-tab-designer" type="button" role="tab" [class.active]="flowWorkspaceSection() === 'designer'" [attr.aria-selected]="flowWorkspaceSection() === 'designer'" aria-controls="wa-flow-panel-designer" (click)="selectFlowWorkspaceSection('designer')"><ui-icon name="edit"/><span><strong>Diseñador</strong><small>Crear o editar un borrador</small></span></button>
            <button id="wa-flow-tab-library" type="button" role="tab" [class.active]="flowWorkspaceSection() === 'library'" [attr.aria-selected]="flowWorkspaceSection() === 'library'" aria-controls="wa-flow-panel-library" (click)="selectFlowWorkspaceSection('library')"><ui-icon name="template"/><span><strong>Biblioteca</strong><small>{{ flowCount('DRAFT') }} borradores · {{ flowCount('PUBLISHED') }} publicados</small></span></button>
          </nav>
          <div id="wa-flow-panel-designer" class="wa-flow-workspace-panel" role="tabpanel" aria-labelledby="wa-flow-tab-designer" [hidden]="flowWorkspaceSection() !== 'designer'">
          <div class="wa-flow-steps" aria-label="Cómo crear y enviar un Flow"><article><b>1</b><span><strong>Diseña</strong><small>Arma el formulario o pide una propuesta a la IA.</small></span></article><article><b>2</b><span><strong>Crea el borrador</strong><small>Meta revisa la estructura y muestra sus validaciones.</small></span></article><article><b>3</b><span><strong>Publica y envía</strong><small>Solo los publicados aparecen en la conversación para enviarlos.</small></span></article></div>
          <aside class="wa-flow-note"><strong>Qué pasa después de publicar</strong><p>Abre una conversación, elige “Enviar WhatsApp Flow” y selecciona el Flow publicado. Ese envío interactivo requiere que la ventana de atención de 24 horas esté abierta. Fuera de esa ventana se necesita una plantilla aprobada con botón Flow; el envío de ese tipo de plantilla aún no está disponible en Margarita. Las respuestas se guardan en el mensaje de la conversación, no como campos del contacto. Los Flows con endpoints de intercambio de datos aún no son compatibles.</p></aside>
            <app-whatsapp-flow-builder [draft]="editingDraft()" [accountId]="data()?.selectedAccountId || null" (saved)="onFlowSaved($event)" (cancelEditing)="editingDraft.set(null)"></app-whatsapp-flow-builder>
          </div>
          <div id="wa-flow-panel-library" class="wa-flow-workspace-panel" role="tabpanel" aria-labelledby="wa-flow-tab-library" [hidden]="flowWorkspaceSection() !== 'library'">
            <section class="wa-flow-library" aria-labelledby="wa-flow-library-title"><header class="wa-library-heading"><div><span class="wa-eyebrow">BIBLIOTECA</span><h3 id="wa-flow-library-title">Mis Flows</h3><p>Selecciona uno para revisar sus validaciones y acciones disponibles.</p></div><div class="wa-library-counts"><span><b>{{ flowCount('DRAFT') }}</b> borradores</span><span><b>{{ flowCount('PUBLISHED') }}</b> publicados</span></div></header>
              <div class="wa-library-toolbar"><label class="wa-flow-search">Buscar<input type="search" [value]="flowSearch()" (input)="flowSearch.set(($any($event.target)).value)" placeholder="Nombre o ID del Flow"></label><div class="wa-flow-filters" role="group" aria-label="Filtrar Flows">@for (filter of flowFilters; track filter.id) { <button type="button" [class.selected]="flowStatusFilter() === filter.id" (click)="flowStatusFilter.set(filter.id)">{{ filter.label }}</button> }</div></div>
              @if (metaAssetsLoading() && !flows()) { <p class="wa-muted" role="status">Cargando biblioteca de Flows…</p> }
              @else if (!flows()?.data?.length) { <div class="wa-library-empty"><strong>Aún no hay Flows en esta cuenta</strong><span>Crea un borrador con el diseñador de arriba para empezar.</span></div> }
              @else if (!filteredFlows().length) { <div class="wa-library-empty"><strong>No encontramos Flows</strong><span>Cambia el filtro o prueba con otro nombre o ID.</span></div> }
              @else { <div class="wa-library-layout"><nav class="wa-flow-list" aria-label="Lista de Flows">@for (flow of filteredFlows(); track metaValue(flow, 'id')) { <button type="button" class="wa-flow-row" [class.selected]="selectedFlowId() === metaValue(flow, 'id')" (click)="selectFlow(metaValue(flow, 'id'))"><span class="wa-flow-row-title">{{ metaValue(flow, 'name') }}</span><span class="wa-flow-status" [class]="'wa-flow-status ' + flowStatusClass(flow)">{{ flowStatusLabel(flow) }}</span><small>ID {{ metaValue(flow, 'id') }}</small></button> }</nav>
                @if (selectedFlow(); as flow) { <article class="wa-flow-detail"><header><div><span class="wa-eyebrow">DETALLE DEL FLOW</span><h4>{{ metaValue(flow, 'name') }}</h4><p>{{ flowCategoriesLabel(flow) }} · ID {{ metaValue(flow, 'id') }}</p></div><span class="wa-flow-status" [class]="'wa-flow-status ' + flowStatusClass(flow)">{{ flowStatusLabel(flow) }}</span></header>
                  @if (flowValidationErrors(flow).length) { <div class="wa-flow-validation" role="alert"><strong>Meta pide corregir estos puntos</strong><ul>@for (issue of flowValidationErrors(flow); track issue) { <li>{{ issue }}</li> }</ul></div> } @else if (flowStatus(flow) === 'DRAFT') { <p class="wa-flow-help">Sin errores reportados por Meta. Aun así, Meta vuelve a validar al publicar.</p> }
                  @if (flowStatus(flow) === 'DRAFT') { <div class="wa-flow-actions">@if (flowToPublish() === metaValue(flow, 'id')) { <button type="button" class="secondary" [disabled]="flowValidationErrors(flow).length > 0 || !!flowActionBusy()" (click)="publishFlow(metaValue(flow, 'id'))">{{ flowActionBusy() ? 'Publicando…' : 'Confirmar publicación' }}</button><button type="button" class="secondary" (click)="flowToPublish.set('')">Cancelar</button> } @else { <button type="button" class="secondary" [disabled]="flowValidationErrors(flow).length > 0 || !!flowActionBusy()" (click)="flowToPublish.set(metaValue(flow, 'id'))">{{ flowValidationErrors(flow).length ? 'Corrige errores para publicar' : 'Publicar para usar' }}</button> }<button type="button" class="secondary" [disabled]="!!flowActionBusy()" (click)="editFlow(metaValue(flow, 'id'))">{{ flowActionBusy() === 'edit' ? 'Abriendo editor…' : 'Editar borrador' }}</button><button type="button" class="wa-flow-danger" [disabled]="!!flowActionBusy()" (click)="deleteDraftFlow(flow)">Eliminar borrador</button></div><small class="wa-flow-footnote">Eliminar es definitivo y solo está disponible para borradores. Editar permite los componentes visuales compatibles.</small> }
                  @else if (flowStatus(flow) === 'PUBLISHED') { <div class="wa-flow-actions"><button type="button" class="secondary" [disabled]="!!flowActionBusy()" (click)="cloneFlow(flow)">{{ flowActionBusy() === 'clone' ? 'Creando copia…' : 'Crear nueva versión' }}</button><button type="button" class="wa-flow-danger" [disabled]="!!flowActionBusy()" (click)="deprecateFlow(flow)">{{ flowActionBusy() === 'deprecate' ? 'Retirando…' : 'Retirar Flow' }}</button></div><small class="wa-flow-footnote">La nueva versión se crea como borrador independiente. Retirar desactiva el uso futuro de este publicado; no borra los mensajes ya enviados.</small> }
                  @else { <p class="wa-flow-help">Este Flow ya no aparece entre las opciones para enviar.</p> }
                </article> }
              </div> }
            </section>
          </div>
          <details class="wa-flow-section"><summary><span>Catálogos conectados</span><span class="wa-section-hint">Productos de Meta</span></summary>@if (catalogs()?.error) { <p class="wa-insight-error" role="alert">{{ catalogs()?.error }}</p> } @else if (catalogs()?.data?.length) { <div class="wa-meta-list">@for (catalog of catalogs()?.data || []; track catalog['id']) { <article><b>{{ metaValue(catalog, 'name') }}</b><span>ID {{ metaValue(catalog, 'id') }} · {{ metaValue(catalog, 'vertical') }}</span><button type="button" class="secondary" (click)="loadCatalogProducts(metaValue(catalog, 'id'))">Ver productos</button>@if (products()[metaValue(catalog, 'id')]; as items) { <ul>@for (product of items; track product['id']) { <li>{{ metaValue(product, 'name') }} · SKU {{ metaValue(product, 'retailer_id') }} · {{ metaValue(product, 'price') }} {{ metaValue(product, 'currency') }}</li> }</ul> }</article> }</div> } @else if (catalogs()) { <p class="wa-muted">No hay catálogos conectados a esta WABA.</p> }</details>
        </section>
        }
        @if (activeSection() === 'numbers') { <section class="wa-card wa-tab-panel"><header class="wa-card-heading"><div><span class="wa-eyebrow">NÚMEROS DE WHATSAPP</span><h2>Administra tus líneas</h2><p>Compara las líneas locales con la WABA seleccionada en Meta.</p></div><div class="wa-actions"><span>{{ currentNumbers().length }} número(s) en Meta · {{ visibleNumbers().length }} visible(s)</span><button type="button" class="secondary" [disabled]="syncingNumbers() || !data()?.account?.isActive" (click)="syncNumbers()"><ui-icon name="refresh"/><span>{{ syncingNumbers() ? 'Sincronizando…' : 'Sincronizar con Meta' }}</span></button></div></header>
          @if (numberSyncError()) { <p class="wa-alert error" role="alert">{{ numberSyncError() }}</p> }
          @if (!currentNumbers().length) { <p class="wa-empty">No hay números activos en esta WABA. Sincroniza con Meta para importar las líneas disponibles.</p> }
          @for (number of visibleNumbers(); track number.id) { <article class="wa-number"><div class="wa-number-top"><div><h3>{{ number.displayName || number.phoneNumber }}</h3><p>{{ number.phoneNumber }} · ID {{ number.phoneNumberId }}</p><div class="wa-badges"><span>{{ number.isActive ? 'Activo' : 'Inactivo' }}</span><span>WABA {{ number.accountActive ? 'activa' : 'desactivada' }}</span><span>IA {{ number.aiEnabled ? 'activa' : 'apagada' }}</span><span>Flujos {{ number.flowsEnabled ? 'activos' : 'apagados' }}</span><span>Guiados {{ number.guidedFlowsEnabled ? 'activos' : 'apagados' }}</span><span>{{ numberStatusLabel(number.status) }}</span><span>Calidad: {{ number.qualityRating || 'sin dato' }}</span>@if (data()?.suggestedNumberId === number.id) { <span class="wa-suggested">Sugerido para abrir conversaciones</span> }</div></div>@if (number.accountActive) { <div class="wa-actions"><form [action]="'/admin/whatsapp/numbers/' + number.id + '/test'" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><button>Probar conexión</button></form><form [action]="'/admin/whatsapp/numbers/' + number.id + '/toggle'" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><button class="secondary" [disabled]="!number.isActive && !!number.status && number.status !== 'CONNECTED'" [title]="!number.isActive && !!number.status && number.status !== 'CONNECTED' ? 'Meta aún no marca esta línea como conectada.' : ''">{{ number.isActive ? 'Desactivar' : 'Activar' }}</button></form><form [action]="'/admin/whatsapp/numbers/' + number.id + '/ai'" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><input type="hidden" name="enabled" [value]="!number.aiEnabled"><button class="secondary">{{ number.aiEnabled ? 'Apagar IA' : 'Encender IA' }}</button></form><form [action]="'/admin/whatsapp/numbers/' + number.id + '/flows'" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><input type="hidden" name="enabled" [value]="!number.flowsEnabled"><button class="secondary">{{ number.flowsEnabled ? 'Apagar flujos' : 'Encender flujos' }}</button></form><form [action]="'/admin/whatsapp/numbers/' + number.id + '/guided-flows'" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><input type="hidden" name="enabled" [value]="!number.guidedFlowsEnabled"><button class="secondary">{{ number.guidedFlowsEnabled ? 'Apagar guiados' : 'Encender guiados' }}</button></form></div> } @else { <p class="wa-warning">Reactiva la WABA para configurar este número.</p> }</div>
            @if (usageById(number.id); as usage) { <div class="wa-usage"><div><strong>Tramo del mes · servicio</strong><span>{{ usage.service.used }} de {{ usage.service.limit }} mensajes · quedan {{ usage.service.remaining }} · {{ usage.service.percent }}%</span></div><progress [class.alert-progress]="usage.alert" [max]="100" [value]="usage.service.percent"></progress><small>Utilidad: {{ usage.utility.used }} (~{{ usage.currency }} {{ usage.utility.cost.toFixed(2) }}) · marketing: {{ usage.marketing.used }} (~{{ usage.currency }} {{ usage.marketing.cost.toFixed(2) }}) · costo estimado: {{ usage.currency }} {{ usage.estimatedCost.toFixed(2) }}</small></div> }
            <div class="wa-number-tools"><button type="button" class="secondary" [disabled]="healthLoading()[number.id]" (click)="loadHealth(number.id)">{{ healthLoading()[number.id] ? 'Consultando…' : 'Consultar salud del número' }}</button>@if (health()[number.id]; as status) { <div class="wa-health" [class.wa-health-warning]="needsAttention(status.number) || isCoexistencePending(status.number)" role="status"><b>Estado:</b> {{ value(status.number, 'status') }} · <b>Nombre:</b> {{ healthName(status.number) }} · <b>Calidad:</b> {{ value(status.number, 'quality_rating') }} · <b>Plataforma:</b> {{ value(status.number, 'platform_type') }} · <b>Rendimiento:</b> {{ throughput(status.number) }}<br><b>WhatsApp Business App:</b> {{ value(status.number, 'is_on_biz_app') }}<br><b>Diagnóstico:</b> {{ coexistenceStatus(status.number) }}<br><small>Meta devolvió el ID {{ value(status.number, 'id') }} para este teléfono; la WABA configurada en Margarita es {{ data()?.account?.businessAccountId }}.</small>@if (needsAttention(status.number)) { <strong> · Requiere revisión en Meta</strong> }</div> }</div>
            <details (toggle)="loadProfile(number.id, $event)"><summary>Perfil de empresa en WhatsApp</summary>@if (profiles()[number.id]; as profile) { <p class="wa-current-profile">Perfil actual: {{ profileSummary(profile) }}</p> }<form class="wa-grid" (submit)="saveProfile($event, number.id)"><label>Acerca de<input name="about" maxlength="139" [value]="profileValue(number.id, 'about')"></label><label>Correo<input name="email" type="email" [value]="profileValue(number.id, 'email')"></label><label>Dirección<input name="address" [value]="profileValue(number.id, 'address')"></label><label>Foto de perfil URL<input name="profile_picture_url" type="url" [value]="profileValue(number.id, 'profile_picture_url')"></label><label>Sitios web (uno por línea)<textarea name="websites" rows="2" [value]="profileValue(number.id, 'websites')"></textarea></label><label>Categoría<input name="vertical" [value]="profileValue(number.id, 'vertical')"></label><label>Descripción<textarea name="description" maxlength="512" rows="3" [value]="profileValue(number.id, 'description')"></textarea></label><button [disabled]="profileSaving()[number.id]">{{ profileSaving()[number.id] ? 'Guardando…' : 'Actualizar perfil' }}</button></form></details>
            <details (toggle)="loadBlockList(number.id, $event)"><summary>Bloquear usuarios en WhatsApp</summary>@if (blockLists()[number.id]; as blockList) { <pre class="wa-block-list">{{ formatBlockList(blockList) }}</pre> }<form class="wa-grid" (submit)="manageBlocks($event, number.id)"><label>Número(s) con lada, separados por coma<input name="users" placeholder="521…" required></label><label>Acción<select name="operation"><option value="POST">Bloquear</option><option value="DELETE">Desbloquear</option></select></label><button>Aplicar</button><button type="button" class="secondary" (click)="loadBlockList(number.id, $event)">Actualizar lista</button></form><small class="wa-muted">Esto solo aplica al bloqueo de WhatsApp y no sustituye la baja interna del contacto.</small></details>
            <details><summary>Editar datos del número</summary><form [action]="'/admin/whatsapp/numbers/' + number.id" method="post" class="wa-grid"><input type="hidden" name="whatsappAccountId" [value]="data()?.selectedAccountId || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><label>Nombre visible<input name="displayName" [value]="number.displayName || ''"></label><label>Teléfono<input name="phoneNumber" [value]="number.phoneNumber"></label><label>Phone Number ID<input name="phoneNumberId" [value]="number.phoneNumberId"></label><button>Guardar número</button></form></details>
          </article> }
          @if (retiredNumbers().length) { <details class="wa-retired"><summary>Retirados de Meta ({{ retiredNumbers().length }})</summary><p>Estas líneas ya no están en esta WABA. Se desactivaron aquí y se conserva su historial.</p>@for (number of retiredNumbers(); track number.id) { <div><strong>{{ number.displayName || number.phoneNumber }}</strong><span>{{ number.phoneNumber }} · ID {{ number.phoneNumberId }}</span><span>Historial conservado</span></div> }</details> }
          @if (data()?.account?.isActive) { <details class="wa-add"><summary>Agregar número manualmente</summary><p>Usa esta opción si todavía no aparece en la lista de la WABA.</p><form action="/admin/whatsapp/numbers" method="post" class="wa-grid"><input type="hidden" name="whatsappAccountId" [value]="data()?.account?.id || ''"><input type="hidden" name="section" value="numbers"><input type="hidden" name="phoneId" [value]="selectedPhoneId()"><label>Nombre visible<input name="displayName"></label><label>Número con lada<input name="phoneNumber" required placeholder="+52…"></label><label>Phone Number ID<input name="phoneNumberId" required></label><button>Agregar número</button></form></details> }
        </section> }
        @if (activeSection() === 'account') {
        <section class="wa-card wa-tab-panel"><h2>Credenciales de la cuenta</h2><p>El nombre ayuda al equipo a reconocer esta WABA. Las credenciales se comparten entre sus números; deja los tokens vacíos para conservar los valores actuales.</p><div class="wa-credential"><span>Nombre</span><b>{{ data()?.account?.displayName }}</b><span>Business Account ID</span><b>{{ data()?.account?.businessAccountId }}</b><span>Estado</span><b>{{ data()?.account?.isActive ? 'Activa' : 'Desactivada' }}</b><span>API Version</span><b>{{ data()?.account?.apiVersion }}</b><span>Access Token</span><b>{{ data()?.account?.maskedAccessToken }}</b><span>Verify Token</span><b>{{ data()?.account?.maskedVerifyToken }}</b></div><form action="/admin/whatsapp/credentials" method="post" class="wa-grid"><input type="hidden" name="whatsappAccountId" [value]="data()?.account?.id || ''"><input type="hidden" name="section" value="account"><label>Nombre para identificarla<input name="displayName" required maxlength="100" [value]="data()?.account?.displayName"></label><label>Business Account ID<input name="businessAccountId" [value]="data()?.account?.businessAccountId"></label><label>API Version<input name="apiVersion" [value]="data()?.account?.apiVersion"></label><label>Nuevo access token<input name="accessToken" autocomplete="off" placeholder="Vacío para conservarlo"></label><label>Nuevo verify token<input name="verifyToken" autocomplete="off" placeholder="Vacío para conservarlo"></label><button>Guardar cambios de la cuenta</button></form><form [action]="'/admin/whatsapp/accounts/' + data()?.account?.id + '/toggle'" method="post"><input type="hidden" name="section" value="account"><button class="secondary">{{ data()?.account?.isActive ? 'Desactivar esta WABA' : 'Reactivar esta WABA' }}</button></form>@if (!data()?.account?.isActive) { <p class="wa-warning">Los números de esta WABA no reciben ni envían mensajes mientras esté desactivada. El historial se conserva.</p> }</section>
        <section class="wa-card wa-tab-panel"><h2>Cifrado de credenciales</h2>@if (data()?.account?.encryptedAtRest) { <p class="wa-secure">Las credenciales están cifradas en la base de datos (AES-256-GCM).</p> } @else { <p class="wa-warning">Las credenciales aún no están cifradas. Configura ENCRYPTION_KEY y cifra los datos almacenados.</p><form action="/admin/whatsapp/encrypt-secrets" method="post"><input type="hidden" name="whatsappAccountId" [value]="data()?.account?.id || ''"><input type="hidden" name="section" value="account"><button>Cifrar credenciales existentes</button></form> }</section>
        <section class="wa-card wa-tab-panel"><h2>Agregar otra cuenta WABA</h2><p>Asigna un nombre interno para diferenciarla. Cada WABA conserva su token, sus números y sus recursos de Meta. El verify token del webhook debe ser el mismo para todas.</p><form action="/admin/whatsapp/account" method="post" class="wa-grid"><label>Nombre para identificarla<input name="displayName" required maxlength="100" placeholder="Soporte México"></label><label>Business Account ID<input name="businessAccountId" required maxlength="40"></label><label>API Version<input name="apiVersion" value="v24.0"></label><label>Access token<input name="accessToken" required autocomplete="off"></label><label>Verify token<input name="verifyToken" required autocomplete="off"></label><button>Agregar cuenta WABA</button></form></section>
        <section class="wa-webhook wa-tab-panel"><h2>Webhook de WhatsApp</h2><p>Callback que debes registrar en Meta: <code>{{ data()?.webhookUrl }}</code>. Para Cloud API suscribe <code>messages</code>. Si el número ya completó Coexistence, suscribe también <code>smb_message_echoes</code>, <code>history</code>, <code>smb_app_state_sync</code> y <code>account_update</code>.</p><aside><strong>Coexistence requiere el alta de Meta</strong><p>Agregar el WABA y suscribir eventos no convierten un número de WhatsApp Business App. Meta debe completar el Embedded Signup de Coexistence para cada número. En “Números”, consulta la salud para verificar que Meta reporte <code>is_on_biz_app: true</code> y <code>platform_type: CLOUD_API</code>.</p><p>Margarita ya registra como salientes los mensajes nuevos enviados desde la app Business que lleguen por <code>smb_message_echoes</code>. No importa automáticamente el historial anterior ni los contactos de los eventos de sincronización inicial.</p></aside></section>
        }
        </main>
        </div>
      }
    }
  `,
  styles: [`:host{display:block;color:#233b35}.wa-heading{margin-bottom:24px}.wa-heading>p{color:#43806a;font-size:var(--fs11);font-weight:700;letter-spacing:.13em}.wa-heading h1{margin:6px 0;font-size:var(--fs29)}.wa-heading span,.wa-card>p,.wa-add>p{color:#6b7b75;line-height:1.6}.wa-card{display:grid;gap:16px;margin:0 0 20px;padding:23px;border:1px solid #e3eae6;border-radius:14px;background:white}.wa-card h2,.wa-webhook h2{margin:0;font-size:var(--fs19)}.wa-card-heading{display:flex;justify-content:space-between;gap:16px}.wa-card-heading p{margin:5px 0;color:#708078}.wa-card-heading>span,.wa-badges span{padding:5px 9px;border-radius:20px;background:#edf4ef;color:#32664f;font-size:var(--fs11)}.wa-number{display:grid;gap:14px;padding:17px;border:1px solid #e5ebe7;border-radius:11px}.wa-number h3{margin:0}.wa-number p{margin:5px 0;color:#718079;font-size:var(--fs12)}.wa-badges,.wa-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}.wa-badges span{font-weight:600}.wa-badges .wa-suggested{background:#fff3d6;color:#765511}.wa-actions form{margin:0}.wa-actions button,.wa-card button{padding:9px 13px;border:0;border-radius:7px;background:#19634d;color:#fff;font:inherit;font-size:var(--fs12);font-weight:650;cursor:pointer}.wa-actions button.secondary{background:#edf2ef;color:#38574a}.wa-usage{display:grid;gap:9px;padding:12px;background:#f5f8f6;border-radius:9px}.wa-usage div{display:flex;justify-content:space-between;gap:10px;font-size:var(--fs12)}.wa-usage small{color:#6d7b75}.wa-usage progress{width:100%;height:9px;accent-color:#36a675}.wa-usage progress.alert-progress{accent-color:#dc9a28}.wa-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.wa-grid label{display:grid;gap:6px;color:#53655d;font-size:var(--fs12);font-weight:650}.wa-grid :is(input,textarea,select){width:100%;padding:10px;border:1px solid #ccd8d1;border-radius:7px;font:inherit}.wa-grid button{align-self:end;justify-self:start}.wa-card aside,.wa-webhook{padding:14px;border-radius:9px;background:#f4f7f5}.wa-card aside p{margin:7px 0;color:#62726b;font-size:var(--fs12)}.wa-card details,.wa-add{padding-top:12px;border-top:1px solid #e7ede9}.wa-card summary{cursor:pointer;font-weight:650}.wa-credential{display:grid;grid-template-columns:150px 1fr;gap:10px 14px;padding:14px;background:#f6f8f7;border-radius:9px;font-size:var(--fs12)}.wa-credential span{color:#718078}.wa-credential b{overflow-wrap:anywhere}.wa-secure{color:#276b4c!important}.wa-warning,.wa-alert.error{padding:12px;border:1px solid #efc7c0;background:#fff0ee;color:#91392f!important;border-radius:8px}.wa-alert{padding:12px;background:#eaf6ef;color:#276b4c;border-radius:8px}.wa-webhook{padding:18px}.wa-webhook p,.wa-muted{color:#566a61;font-size:var(--fs13);line-height:1.7;overflow-wrap:anywhere}.wa-empty{padding:12px;background:#fff4da;border-radius:8px}.wa-loading{color:#718078}.wa-number-tools,.wa-health{display:grid;gap:8px}.wa-health,.wa-current-profile,.wa-block-list{margin:0;padding:10px;border-radius:8px;background:#f5f8f6;color:#52645b;font-size:var(--fs12);overflow-wrap:anywhere}.wa-block-list{white-space:pre-wrap;max-height:220px;overflow:auto}.wa-card button:disabled{opacity:.65;cursor:wait}.wa-account-health,.wa-analytics-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:10px}.wa-account-health>span,.wa-analytics-grid article{display:grid;gap:5px;padding:12px;border:1px solid #e5ebe7;border-radius:9px;background:#f8faf8}.wa-account-health small,.wa-analytics-grid small,.wa-analytics-heading small{color:#748078;font-size:var(--fs11)}.wa-account-health b{overflow-wrap:anywhere}.wa-analytics-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:12px;border-top:1px solid #e7ede9}.wa-analytics-heading>div:first-child{display:grid;gap:3px}.wa-periods{display:flex;gap:6px}.wa-periods button{padding:7px 10px!important;border:1px solid #dbe5de!important;color:#365848!important;background:#f5f8f6!important}.wa-periods button.selected{color:#fff!important;background:#19634d!important}.wa-analytics-grid b{font-size:var(--fs22)}.wa-analytics-grid span{color:#5d6f65;font-size:var(--fs12);line-height:1.5}.wa-insight-error{color:#9a453e!important;font-size:var(--fs12)}.wa-meta-insights details{padding-top:0;border:0}.wa-meta-insights ul{margin:6px 0;padding-left:20px;color:#566a61;font-size:var(--fs12)}.wa-eyebrow{display:block;margin-bottom:3px;color:#9a6b19;font-size:var(--fs11);font-weight:750;letter-spacing:.1em}.wa-meta-insights,.wa-flows-card{box-shadow:0 5px 20px #193d2b0b}.wa-meta-insights .wa-account-health>span{min-height:82px;align-content:center}.wa-analytics-grid article{min-height:112px;align-content:center}.wa-analytics-grid article b{font-variant-numeric:tabular-nums}.wa-flow-note{border:1px solid #ead9ad!important;background:#fff9e9!important;color:#634f26}.wa-flow-note p{margin:6px 0 0!important;color:#695c40!important;font-size:var(--fs13)!important;line-height:1.6}.wa-flow-section{padding:14px!important;border:1px solid #e5ebe7!important;border-radius:10px;background:#fbfcfb}.wa-flow-section summary{display:flex;align-items:center;justify-content:space-between;gap:10px;list-style:none}.wa-flow-section summary::-webkit-details-marker{display:none}.wa-flow-section summary:after{content:'＋';color:#19634d;font-size:var(--fs18)}.wa-flow-section[open] summary:after{content:'−'}.wa-section-hint{margin-left:auto;color:#748078;font-size:var(--fs12);font-weight:450}.wa-card :is(button,input,textarea,select,summary):focus-visible{outline:3px solid #d59b30;outline-offset:2px}.wa-card button:hover:not(:disabled){filter:brightness(.96);transform:translateY(-1px)}.wa-card button{transition:transform .16s ease-out,filter .16s ease-out}.wa-card button:active:not(:disabled){transform:translateY(1px)}:host-context(html.dark){color:#e2e8f0}:host-context(html.dark) .wa-card{background:#0f172a;border-color:#243247}:host-context(html.dark) .wa-alert.error{background:#3a2522;border-color:#75423d;color:#ffc2b8!important}:host-context(html.dark) .wa-card-heading p,:host-context(html.dark) .wa-card>p,:host-context(html.dark) .wa-heading span,:host-context(html.dark) .wa-muted,:host-context(html.dark) .wa-section-hint{color:#a8b6c9}:host-context(html.dark) .wa-account-health>span,:host-context(html.dark) .wa-analytics-grid article,:host-context(html.dark) .wa-number,:host-context(html.dark) .wa-flow-section{background:#111c2e;border-color:#243247}:host-context(html.dark) .wa-flow-note{background:#2a2110!important;border-color:#78350f!important;color:#fde68a}:host-context(html.dark) .wa-flow-note p{color:#fde68a!important}:host-context(html.dark) .wa-health,:host-context(html.dark) .wa-current-profile,:host-context(html.dark) .wa-block-list,:host-context(html.dark) .wa-usage,:host-context(html.dark) .wa-card aside{background:#172033;color:#cbd5e1}:host-context(html.dark) .wa-grid :is(input,textarea,select){background:#0b1220;border-color:#334155;color:#e2e8f0}:host-context(html.dark) .wa-analytics-grid span{color:#cbd5e1}.wa-card .wa-flow-actions button.secondary{border:1px solid #dbe5de;background:#f3f7f4;color:#365848}.wa-card .wa-flow-actions button.secondary:hover:not(:disabled){border-color:#bfd2c4;background:#e8f1eb;color:#234b36}.wa-card .wa-flow-actions button.wa-flow-danger{border:1px solid #ecd5d1}.wa-flow-section[open] summary:after{content:'−'}@media(max-width:650px){.wa-card{padding:16px}.wa-card-heading,.wa-usage div,.wa-analytics-heading{display:grid}.wa-credential{grid-template-columns:1fr}.wa-actions{gap:6px}.wa-periods button{flex:1}.wa-periods{width:100%}.wa-section-hint{margin-left:0}.wa-flow-section summary{align-items:flex-start;flex-wrap:wrap}.wa-form-actions button{width:100%}}@media(prefers-reduced-motion:reduce){.wa-card button{transition:none}.wa-card button:hover:not(:disabled),.wa-card button:active:not(:disabled){transform:none}}
`, `.wa-card-heading>.wa-actions{align-items:flex-end;justify-content:flex-end;margin-top:0}.wa-retired{display:grid;gap:10px;padding:14px;border:1px solid #e7ede9;border-radius:10px;background:#f7f9f7}.wa-retired>p{margin:0;color:#687970;font-size:var(--fs13)}.wa-retired>div{display:grid;grid-template-columns:minmax(120px,1fr) auto auto;gap:12px;align-items:center;padding-top:8px;border-top:1px solid #e1e8e3;font-size:var(--fs12)}.wa-retired>div span{color:#65756d}:host-context(html.dark) .wa-retired{background:#111c2e;border-color:#243247}:host-context(html.dark) .wa-retired>p,:host-context(html.dark) .wa-retired>div span{color:#a8b6c9}@media(max-width:650px){.wa-card-heading>.wa-actions{align-items:stretch}.wa-retired>div{grid-template-columns:1fr;gap:4px}}`]
})
export class AdminWhatsAppPage {
  protected readonly data = signal<WhatsAppData | null>(null); protected readonly loading = signal(true); protected readonly accountSwitching = signal(false); protected readonly syncingNumbers = signal(false); protected readonly numberSyncError = signal(''); protected readonly error = signal(''); protected readonly message = signal('');
  protected readonly pendingAccountId = signal('');
  protected readonly health = signal<Record<string, NumberHealth>>({});
  protected readonly healthLoading = signal<Record<string, boolean>>({});
  protected readonly accountHealth = signal<MetaAccountHealth | null>(null);
  protected readonly accountHealthLoading = signal(false);
  protected readonly analytics = signal<MetaAnalytics | null>(null);
  protected readonly analyticsLoading = signal(false);
  protected readonly analyticsDays = signal(30);
  protected readonly profiles = signal<Record<string, ProfileData>>({});
  protected readonly profileSaving = signal<Record<string, boolean>>({});
  protected readonly blockLists = signal<Record<string, unknown>>({});
  protected readonly metaAssetsLoading = signal(false);
  protected readonly flows = signal<MetaRows | null>(null); protected readonly catalogs = signal<MetaRows | null>(null);
  protected readonly products = signal<Record<string, Array<Record<string, unknown>>>>({});
  protected readonly flowToPublish = signal('');
  protected readonly flowSearch = signal('');
  protected readonly flowStatusFilter = signal('ALL');
  protected readonly selectedFlowId = signal('');
  protected readonly flowActionBusy = signal('');
  protected readonly editingDraft = signal<EditableWhatsAppFlow | null>(null);
  protected readonly flowsVisited = signal(false);
  protected readonly flowWorkspaceSection = signal<'designer' | 'library'>('designer');
  protected readonly flowFilters = [
    { id: 'ALL', label: 'Todos' }, { id: 'DRAFT', label: 'Borradores' },
    { id: 'PUBLISHED', label: 'Publicados' }, { id: 'DEPRECATED', label: 'Retirados' }
  ];
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly filteredFlows = computed(() => {
    const query = this.flowSearch().trim().toLocaleLowerCase('es');
    const status = this.flowStatusFilter();
    return (this.flows()?.data || []).filter((flow) => {
      const flowStatus = this.flowStatus(flow);
      const matchesStatus = status === 'ALL' || flowStatus === status;
      const matchesQuery = !query || `${this.metaValue(flow, 'name')} ${this.metaValue(flow, 'id')}`.toLocaleLowerCase('es').includes(query);
      return matchesStatus && matchesQuery;
    });
  });
  protected readonly selectedFlow = computed(() => {
    const visible = this.filteredFlows();
    return visible.find((flow) => this.metaValue(flow, 'id') === this.selectedFlowId()) || visible[0] || null;
  });
  protected readonly activeSection = signal<WhatsAppSection>('overview');
  protected readonly selectedPhoneId = signal('all');
  protected readonly currentNumbers = computed(() => (this.data()?.numbers || []).filter((number) => number.status !== 'REMOVED_FROM_WABA'));
  protected readonly retiredNumbers = computed(() => (this.data()?.numbers || []).filter((number) => number.status === 'REMOVED_FROM_WABA'));
  protected readonly visibleNumbers = computed(() => {
    const numbers = this.currentNumbers();
    const selectedId = this.selectedPhoneId();
    return selectedId === 'all' ? numbers : numbers.filter((number) => number.id === selectedId);
  });
  private accountScopedUrl(path: string): string {
    const accountId = this.data()?.selectedAccountId;
    if (!accountId) return path;
    return `${path}${path.includes('?') ? '&' : '?'}accountId=${encodeURIComponent(accountId)}`;
  }
  protected readonly tabAnimation = signal(true);
  constructor() {
    const query = new URLSearchParams(window.location.search);
    const section = query.get('section');
    const phoneId = query.get('phoneId');
    if (section === 'overview' || section === 'numbers' || section === 'flows' || section === 'account') this.activeSection.set(section);
    if (phoneId) this.selectedPhoneId.set(phoneId);
    if (section === 'flows') this.flowsVisited.set(true);
    void this.load();
  }
  protected selectPhone(event: Event): void {
    const phoneId = (event.target as HTMLSelectElement).value;
    this.selectedPhoneId.set(phoneId);
    const url = new URL(window.location.href);
    if (phoneId === 'all') url.searchParams.delete('phoneId');
    else url.searchParams.set('phoneId', phoneId);
    window.history.replaceState(null, '', url);
  }
  protected selectFlowWorkspaceSection(section: 'designer' | 'library'): void { this.flowWorkspaceSection.set(section); }
  protected openSection(section: WhatsAppSection): void {
    if (section === this.activeSection()) return;
    this.tabAnimation.set(false);
    this.activeSection.set(section);
    requestAnimationFrame(() => this.tabAnimation.set(true));
    if (section === 'flows') {
      this.flowsVisited.set(true);
      if (!this.flows() || !this.catalogs()) void this.loadMetaAssets();
    }
  }
  protected usageById(id: string): Usage | undefined { return this.data()?.usage?.find((row) => row.numberId === id); }
  protected profileValue(id: string, field: string): string {
    const value = this.profiles()[id]?.[field];
    return Array.isArray(value) ? value.join('\n') : value || '';
  }
  protected value(data: Record<string, unknown> | undefined, field: string): string {
    const value = data?.[field];
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (value && typeof value === 'object') return JSON.stringify(value);
    return 'sin dato';
  }
  protected metaValue(data: Record<string, unknown>, field: string): string {
    const value = data[field];
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (value && typeof value === 'object') return JSON.stringify(value);
    return 'sin dato';
  }
  protected formatDuration(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
  protected async loadAccountHealth(): Promise<void> {
    this.accountHealthLoading.set(true);
    try {
      const response = await fetch(this.accountScopedUrl('/admin/whatsapp/account-health'), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as MetaAccountHealth & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo consultar el estado WABA.');
      this.accountHealth.set(result);
    } catch (reason) { this.accountHealth.set({ accountError: reason instanceof Error ? reason.message : 'No se pudo consultar el estado WABA.' }); }
    finally { this.accountHealthLoading.set(false); }
  }
  protected async loadAnalytics(days: number): Promise<void> {
    this.analyticsDays.set(days);
    this.analyticsLoading.set(true);
    const accountAtStart = this.data()?.selectedAccountId || '';
    const end = Math.floor(Date.now() / 1000);
    const start = end - days * 86400;
    try {
      const response = await fetch(this.accountScopedUrl(`/admin/whatsapp/analytics?start=${start}&end=${end}`), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as MetaAnalytics & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo consultar la analítica de Meta.');
      if ((this.data()?.selectedAccountId || '') === accountAtStart) this.analytics.set(result);
    } catch (reason) {
      if ((this.data()?.selectedAccountId || '') === accountAtStart) this.analytics.set({ currency: '', pricing: null, calls: null, delivery: null, pricingError: reason instanceof Error ? reason.message : 'No se pudo consultar la analítica.', deliveryError: 'No se pudo consultar la analítica agregada de entrega.' });
    } finally { this.analyticsLoading.set(false); }
  }
  protected throughput(data: Record<string, unknown> | undefined): string {
    const value = data?.['throughput'];
    return value && typeof value === 'object' ? String((value as Record<string, unknown>)['level'] || 'sin dato') : String(value || 'sin dato');
  }
  protected isCoexistencePending(data: Record<string, unknown> | undefined): boolean {
    return data?.['is_on_biz_app'] === true && String(data['platform_type'] || '').toUpperCase() !== 'CLOUD_API';
  }
  protected coexistenceStatus(data: Record<string, unknown> | undefined): string {
    const isOnBusinessApp = data?.['is_on_biz_app'] === true;
    const platform = String(data?.['platform_type'] || '').toUpperCase();
    if (isOnBusinessApp && platform === 'CLOUD_API') return 'Coexistence activo según Meta: WhatsApp Business App y Cloud API.';
    if (isOnBusinessApp && platform === 'ON_PREMISE') return 'Aún figura como ON_PREMISE. Este número todavía no está en estado Cloud API/Coexistence; suscribir la WABA al webhook no lo convierte.';
    if (isOnBusinessApp) return `Meta indica que está en WhatsApp Business App (${platform || 'plataforma sin informar'}), pero no confirma Coexistence.`;
    if (platform === 'CLOUD_API') return 'Cloud API activo; Meta no indica que este número siga vinculado a WhatsApp Business App.';
    return 'Meta no confirma que este número tenga Coexistence habilitado.';
  }
  protected healthName(data: Record<string, unknown> | undefined): string {
    const status = this.value(data, 'name_status');
    return status === 'sin dato' ? this.value(data, 'verified_name') : status;
  }
  protected needsAttention(data: Record<string, unknown> | undefined): boolean {
    return /RESTRICT|DISABLED|BLOCK|REJECT|RED|LOW/.test(`${this.value(data, 'status')} ${this.value(data, 'name_status')} ${this.value(data, 'quality_rating')}`.toUpperCase());
  }
  protected profileSummary(profile: ProfileData): string {
    return [profile['about'], profile['email'], profile['address'], profile['description']].filter(Boolean).join(' · ') || 'sin datos';
  }
  protected formatBlockList(value: unknown): string { return JSON.stringify(value, null, 2); }
  protected async loadMetaAssets(): Promise<void> {
    this.metaAssetsLoading.set(true);
    try {
      const [flowResult, catalogResult] = await Promise.allSettled([
        fetch(this.accountScopedUrl('/admin/whatsapp/flows'), { credentials: 'same-origin', headers: { Accept: 'application/json' } }),
        fetch(this.accountScopedUrl('/admin/whatsapp/catalogs'), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      ]);
      if (flowResult.status === 'rejected') throw new Error('No se pudieron consultar los Flows.');
      const flowData = await flowResult.value.json() as MetaRows;
      if (!flowResult.value.ok) throw new Error(flowData.error || 'No se pudieron consultar los Flows.');
      this.flows.set(flowData);
      const ids = (flowData.data || []).map((flow) => this.metaValue(flow, 'id'));
      if (!ids.includes(this.selectedFlowId())) this.selectedFlowId.set(ids[0] || '');
      if (catalogResult.status === 'rejected') this.catalogs.set({ error: 'No se pudo consultar el catálogo de Meta.' });
      else {
        const catalogData = await catalogResult.value.json() as MetaRows;
        this.catalogs.set(catalogResult.value.ok ? catalogData : { error: catalogData.error || 'No se pudo consultar el catálogo de Meta.' });
      }
      this.error.set('');
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudieron consultar los recursos de Meta.'); }
    finally { this.metaAssetsLoading.set(false); }
  }
  protected async onFlowSaved(action: 'created' | 'updated'): Promise<void> {
    this.editingDraft.set(null);
    this.message.set(action === 'updated' ? 'Borrador actualizado en Meta.' : 'Borrador creado en Meta. Revisa sus validaciones antes de publicarlo.');
    await this.loadMetaAssets();
  }
  protected flowStatus(flow: Record<string, unknown>): string { return this.metaValue(flow, 'status').toUpperCase(); }
  protected flowStatusLabel(flow: Record<string, unknown>): string {
    return ({ DRAFT: 'Borrador', PUBLISHED: 'Publicado', DEPRECATED: 'Retirado' } as Record<string, string>)[this.flowStatus(flow)] || 'Estado desconocido';
  }
  protected flowStatusClass(flow: Record<string, unknown>): string { return `status-${this.flowStatus(flow).toLowerCase()}`; }
  protected flowCount(status: string): number { return (this.flows()?.data || []).filter((flow) => this.flowStatus(flow) === status).length; }
  protected flowCategoriesLabel(flow: Record<string, unknown>): string {
    const categories = flow['categories'];
    return Array.isArray(categories) && categories.length ? categories.map(String).join(' · ') : 'Sin categoría';
  }
  protected selectFlow(id: string): void { this.selectedFlowId.set(id); this.flowToPublish.set(''); }
  protected async editFlow(flowId: string): Promise<void> {
    this.flowActionBusy.set('edit'); this.error.set('');
    try {
      const response = await fetch(this.accountScopedUrl(`/admin/whatsapp/flows/${encodeURIComponent(flowId)}/editor`), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as EditableWhatsAppFlow & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo abrir el editor del borrador.');
      this.editingDraft.set(result);
      this.selectedFlowId.set(flowId);
      this.flowWorkspaceSection.set('designer');
      requestAnimationFrame(() => {
        const builder = document.querySelector('app-whatsapp-flow-builder');
        builder?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
      });
    } catch (reason) {
      this.error.set(reason instanceof Error ? reason.message : 'No se pudo abrir el editor del borrador.');
      requestAnimationFrame(() => document.querySelector('.wa-heading')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }));
    }
    finally { this.flowActionBusy.set(''); }
  }
  protected async deleteDraftFlow(flow: Record<string, unknown>): Promise<void> {
    const id = this.metaValue(flow, 'id');
    const accepted = await this.confirmDialog.confirm({ title: 'Eliminar borrador', message: `Se eliminará “${this.metaValue(flow, 'name')}” de Meta. Esta acción es definitiva y solo está disponible para borradores.`, confirmText: 'Eliminar borrador', danger: true });
    if (!accepted) return;
    await this.runFlowAction('delete', `/admin/whatsapp/flows/${encodeURIComponent(id)}`, 'DELETE', 'Borrador eliminado de Meta.');
  }
  protected async cloneFlow(flow: Record<string, unknown>): Promise<void> {
    const sourceId = this.metaValue(flow, 'id');
    this.flowActionBusy.set('clone'); this.error.set('');
    try {
      const response = await fetch(this.accountScopedUrl(`/admin/whatsapp/flows/${encodeURIComponent(sourceId)}/clone`), { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok) throw new Error(result.error || 'Meta no pudo crear la nueva versión.');
      if (!result.id) throw new Error('Meta creó la copia, pero no devolvió su ID. Actualiza la lista para abrirla.');
      this.selectedFlowId.set(result.id);
      this.message.set('Nueva versión creada como borrador. Abriendo el editor…');
      await this.loadMetaAssets();
      await this.editFlow(result.id);
    } catch (reason) {
      this.error.set(reason instanceof Error ? reason.message : 'No se pudo crear la nueva versión.');
      requestAnimationFrame(() => document.querySelector('.wa-heading')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }));
    }
    finally { this.flowActionBusy.set(''); }
  }
  protected async deprecateFlow(flow: Record<string, unknown>): Promise<void> {
    const accepted = await this.confirmDialog.confirm({ title: 'Retirar Flow publicado', message: `“${this.metaValue(flow, 'name')}” dejará de estar disponible para nuevos envíos. Los mensajes ya enviados no se borran.`, confirmText: 'Retirar Flow', danger: true });
    if (!accepted) return;
    await this.runFlowAction('deprecate', `/admin/whatsapp/flows/${encodeURIComponent(this.metaValue(flow, 'id'))}/deprecate`, 'DELETE', 'Flow retirado en Meta.');
  }
  private async runFlowAction(action: string, url: string, method: 'POST' | 'DELETE', successMessage: string): Promise<void> {
    this.flowActionBusy.set(action); this.error.set('');
    try {
      const response = await fetch(this.accountScopedUrl(url), { method, credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok) throw new Error(result.error || 'Meta no pudo completar la acción del Flow.');
      this.message.set(successMessage);
      if (result.id) this.selectedFlowId.set(result.id);
      await this.loadMetaAssets();
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo completar la acción del Flow.'); }
    finally { this.flowActionBusy.set(''); }
  }
  protected flowValidationErrors(flow: Record<string, unknown>): string[] {
    const errors = flow['validation_errors'];
    if (!Array.isArray(errors)) return [];
    return errors.map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return '';
      const row = item as Record<string, unknown>;
      const message = [row['error_message'], row['message'], row['error']].find((part): part is string => typeof part === 'string' && part.length > 0);
      const field = typeof row['field'] === 'string' ? row['field'] : '';
      const code = typeof row['error_code'] === 'string' || typeof row['error_code'] === 'number' ? String(row['error_code']) : '';
      return [field, message || code].filter(Boolean).join(': ');
    }).filter(Boolean);
  }
  protected async publishFlow(flowId: string): Promise<void> {
    this.flowActionBusy.set(flowId);
    try { const response = await fetch(this.accountScopedUrl(`/admin/whatsapp/flows/${encodeURIComponent(flowId)}/publish`), { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } }); const result = await response.json() as { error?: string }; if (!response.ok) throw new Error(result.error || 'No se pudo publicar el Flow.'); this.flowToPublish.set(''); this.message.set('Flow publicado en Meta.'); await this.loadMetaAssets(); }
    catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo publicar el Flow.'); }
    finally { this.flowActionBusy.set(''); }
  }
  protected async loadCatalogProducts(catalogId: string): Promise<void> {
    try { const response = await fetch(this.accountScopedUrl(`/admin/whatsapp/catalogs/${encodeURIComponent(catalogId)}/products`), { credentials: 'same-origin', headers: { Accept: 'application/json' } }); const result = await response.json() as MetaRows; if (!response.ok) throw new Error(result.error || 'No se pudieron consultar los productos.'); this.products.update((current) => ({ ...current, [catalogId]: result.data || [] })); }
    catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudieron consultar los productos.'); }
  }
  protected async loadHealth(id: string): Promise<void> {
    this.healthLoading.update((state) => ({ ...state, [id]: true }));
    try {
      const response = await fetch(`/admin/whatsapp/numbers/${encodeURIComponent(id)}/health`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as NumberHealth & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo consultar el estado del número en Meta.');
      this.health.update((current) => ({ ...current, [id]: result }));
      this.error.set('');
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo consultar el estado del número.'); }
    finally { this.healthLoading.update((state) => ({ ...state, [id]: false })); }
  }
  protected numberStatusLabel(status: string | null): string {
    if (status === 'CONNECTED') return 'Conectado en Meta';
    if (status === 'REMOVED_FROM_WABA') return 'Retirado de Meta';
    return status || 'Sin estado de Meta';
  }
  protected async syncNumbers(): Promise<void> {
    const accountId = this.data()?.selectedAccountId;
    if (!accountId || this.syncingNumbers()) return;
    const accepted = await this.confirmDialog.confirm({
      title: 'Sincronizar números con Meta',
      message: 'Se comparará esta WABA con Margarita. Las líneas que ya no estén en Meta se desactivarán y pasarán a “Retirados de Meta”; su historial se conservará. Las líneas nuevas conectadas se importarán con IA y flujos apagados para que puedas revisarlas antes de activarlos.',
      confirmText: 'Sincronizar'
    });
    if (!accepted) return;

    this.syncingNumbers.set(true);
    this.numberSyncError.set('');
    this.error.set('');
    this.message.set('Consultando los números de la WABA…');
    try {
      const response = await fetch(`/admin/whatsapp/accounts/${encodeURIComponent(accountId)}/sync-numbers`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      const result = await response.json() as { added?: number; updated?: number; unchanged?: number; deactivatedByMetaStatus?: number; removedFromWaba?: number; error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudieron sincronizar los números.');

      const refresh = await fetch(`/admin/whatsapp?accountId=${encodeURIComponent(accountId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const refreshed = await refresh.json() as WhatsAppData;
      if (!refresh.ok) throw new Error(refreshed.error || 'Meta se sincronizó, pero no se pudo actualizar la lista local. Recarga la página.');
      this.data.set(refreshed);
      this.numberSyncError.set('');
      if (this.selectedPhoneId() !== 'all' && !this.currentNumbers().some((number) => number.id === this.selectedPhoneId())) {
        this.selectedPhoneId.set('all');
        const url = new URL(window.location.href);
        url.searchParams.delete('phoneId');
        window.history.replaceState(null, '', url);
      }

      const parts = [`${result.added || 0} agregado(s)`, `${result.updated || 0} actualizado(s)`];
      if (result.removedFromWaba) parts.push(`${result.removedFromWaba} retirado(s) de Meta y desactivado(s)`);
      if (result.deactivatedByMetaStatus) parts.push(`${result.deactivatedByMetaStatus} desactivado(s) por estado de Meta`);
      if (result.unchanged) parts.push(`${result.unchanged} sin cambios`);
      this.message.set(`Sincronización completa: ${parts.join(' · ')}.`);
    } catch (reason) {
      this.numberSyncError.set(reason instanceof Error ? reason.message : 'No se pudieron sincronizar los números con Meta.');
      this.error.set('');
      this.message.set('');
    } finally { this.syncingNumbers.set(false); }
  }
  protected async loadProfile(id: string, event: Event): Promise<void> {
    if (!(event.currentTarget as HTMLDetailsElement | null)?.open || this.profiles()[id]) return;
    try {
      const response = await fetch(`/admin/whatsapp/numbers/${encodeURIComponent(id)}/profile`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as { data?: ProfileData[] } & ProfileData & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el perfil de Meta.');
      const profile = Array.isArray(result.data) ? result.data[0] || {} : result;
      this.profiles.update((current) => ({ ...current, [id]: profile }));
      this.error.set('');
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo cargar el perfil.'); }
  }
  protected async saveProfile(event: Event, id: string): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const formData = new FormData(form);
    const profile: ProfileData = {};
    for (const field of ['about', 'email', 'address', 'profile_picture_url', 'description', 'vertical']) profile[field] = String(formData.get(field) || '').trim();
    profile['websites'] = String(formData.get('websites') || '').split(/\r?\n/).map((site) => site.trim()).filter(Boolean);
    this.profileSaving.update((state) => ({ ...state, [id]: true }));
    try {
      const response = await fetch(`/admin/whatsapp/numbers/${encodeURIComponent(id)}/profile`, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(profile) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar el perfil de Meta.');
      this.profiles.update((current) => ({ ...current, [id]: profile }));
      this.message.set('Perfil de empresa actualizado en Meta.'); this.error.set('');
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo actualizar el perfil.'); }
    finally { this.profileSaving.update((state) => ({ ...state, [id]: false })); }
  }
  protected async loadBlockList(id: string, event: Event): Promise<void> {
    const target = event.currentTarget as HTMLDetailsElement | null;
    if (target && 'open' in target && !target.open && event.type === 'toggle') return;
    try {
      const response = await fetch(`/admin/whatsapp/numbers/${encodeURIComponent(id)}/blocked-users`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo consultar la lista de bloqueos.');
      this.blockLists.update((current) => ({ ...current, [id]: result })); this.error.set('');
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo consultar la lista de bloqueos.'); }
  }
  protected async manageBlocks(event: Event, id: string): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const values = new FormData(form);
    const users = String(values.get('users') || '').split(/[\s,]+/).map((user) => user.trim()).filter(Boolean);
    const method = String(values.get('operation') || 'POST');
    try {
      const response = await fetch(`/admin/whatsapp/numbers/${encodeURIComponent(id)}/blocked-users`, { method, credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify({ users }) }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo cambiar el bloqueo.');
      this.blockLists.update((current) => ({ ...current, [id]: result })); this.message.set(method === 'POST' ? 'Usuario(s) bloqueado(s) en WhatsApp.' : 'Bloqueo(s) retirado(s) en WhatsApp.'); this.error.set(''); form.reset();
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo cambiar el bloqueo.'); }
  }
  protected selectAccount(event: Event): void {
    const select = event.currentTarget as HTMLSelectElement;
    const accountId = select.value;
    if (!this.data()?.accounts?.some((account) => account.id === accountId)) return;
    this.pendingAccountId.set(accountId);
    this.error.set('');
  }

  protected hasPendingAccountSelection(): boolean {
    const pendingId = this.pendingAccountId();
    return Boolean(pendingId && pendingId !== this.data()?.selectedAccountId);
  }

  protected async applyAccountSelection(): Promise<void> {
    const accountId = this.pendingAccountId();
    if (!accountId || !this.data()?.accounts?.some((account) => account.id === accountId)) return;
    if (accountId === this.data()?.selectedAccountId || this.accountSwitching()) return;
    this.accountSwitching.set(true);
    this.error.set('');
    try {
      const response = await fetch(`/admin/whatsapp?accountId=${encodeURIComponent(accountId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      });
      const result = await response.json() as WhatsAppData;
      if (!response.ok) throw new Error(result.error || 'No se pudo cambiar la cuenta de WhatsApp.');
      if (result.selectedAccountId !== accountId || result.account?.id !== accountId) {
        throw new Error('El servidor no confirmó la WABA seleccionada. Vuelve a intentarlo.');
      }

      this.data.set(result);
      this.pendingAccountId.set(accountId);
      this.selectedPhoneId.set('all');
      this.accountHealth.set(null);
      this.analytics.set(null);
      this.health.set({});
      this.profiles.set({});
      this.blockLists.set({});
      this.flows.set(null);
      this.catalogs.set(null);
      this.products.set({});
      this.selectedFlowId.set('');
      this.editingDraft.set(null);

      const url = new URL(window.location.href);
      url.searchParams.set('accountId', accountId);
      url.searchParams.set('section', this.activeSection());
      url.searchParams.delete('phoneId');
      url.searchParams.delete('success');
      url.searchParams.delete('error');
      window.history.replaceState(null, '', url);
      if (this.activeSection() === 'flows') await this.loadMetaAssets();
    } catch (reason) {
      this.pendingAccountId.set(this.data()?.selectedAccountId || '');
      this.error.set(reason instanceof Error ? reason.message : 'No se pudo cambiar la cuenta de WhatsApp.');
    } finally {
      this.accountSwitching.set(false);
    }
  }

  private async load(): Promise<void> {
    try {
      const query = new URLSearchParams(window.location.search);
      const accountId = query.get('accountId');
      const endpoint = accountId ? `/admin/whatsapp?accountId=${encodeURIComponent(accountId)}` : '/admin/whatsapp';
      const response = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
      const result = await response.json() as WhatsAppData;
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar la cuenta de WhatsApp.');
      this.data.set(result);
      this.pendingAccountId.set(result.selectedAccountId || '');
      const phoneId = query.get('phoneId');
      const validPhoneId = phoneId && result.numbers.some((number) => number.id === phoneId && number.status !== 'REMOVED_FROM_WABA') ? phoneId : null;
      this.selectedPhoneId.set(validPhoneId || 'all');
      if (phoneId && !validPhoneId) {
        const url = new URL(window.location.href);
        url.searchParams.delete('phoneId');
        window.history.replaceState(null, '', url);
      }
      if (result.error) this.error.set(result.error);

      const operationError = query.get('error');
      const knownErrors: Record<string, string> = {
        account_duplicate: 'Esta WABA ya está conectada. Revisa las cuentas existentes antes de volver a agregarla.',
        account_verify_token: 'El verify token debe coincidir con META_VERIFY_TOKEN y con el webhook configurado en Meta.',
        account_create: 'No se pudo agregar la WABA. Verifica el Business Account ID y las credenciales; revisa si la cuenta ya aparece antes de reintentar.',
        number_plan_limit: 'El plan llegó al límite de números activos. Desactiva una línea activa o cambia el plan para agregar otra.',
        number_duplicate: 'Este Phone Number ID ya está registrado en Margarita. Revisa la WABA a la que pertenece antes de agregarlo manualmente.',
        subscription_inactive: 'La suscripción del espacio no está activa. Reactiva el plan para agregar números.',
        account_inactive: 'La WABA seleccionada está desactivada. Actívala antes de agregar el número.',
      };
      if (operationError) this.error.set(knownErrors[operationError] || 'No se pudo completar la operación de WhatsApp.');

      const success = query.get('success');
      if (success) {
        this.message.set(success === 'connection'
          ? 'Conexión con Meta validada correctamente.'
          : success === 'encrypted'
            ? 'Credenciales cifradas en la base de datos.'
            : success === 'account_created'
              ? 'Cuenta WABA agregada correctamente.'
              : 'Cambios guardados correctamente.');
      }
    } catch (reason) {
      this.error.set(reason instanceof Error ? reason.message : 'Ocurrió un error inesperado.');
    } finally {
      this.loading.set(false);
    }
  }
}
