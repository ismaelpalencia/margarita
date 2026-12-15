import { Component, ElementRef, HostListener, OnDestroy, ViewChild, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { CallButtonComponent } from './ui/call-button.component';
import { ConfirmDialogService } from './ui/confirm-dialog.service';
import { IconComponent } from './ui/icon.component';

interface ConversationMessage {
  id: string;
  wamid?: string | null;
  direction: string;
  type: string;
  status: string;
  source: string;
  body: string | null;
  mediaId: string | null;
  mediaAvailable?: boolean;
  mediaScanStatus?: 'NOT_REQUIRED' | 'PENDING' | 'CLEAN' | 'BLOCKED' | 'ERROR';
  isInternalNote: boolean;
  aiSuggestionId: string | null;
  replyTitle: string | null;
  replyId: string | null;
  interactiveType: string | null;
  flowResponse: Array<{ label: string; value: string }>;
  replyToMessageId?: string | null;
  createdAt: string;
  errorText: string | null;
  deletedAt?: string | null;
}

interface SharedContactCard {
  name: string;
  fields: Array<{ label: string; value: string }>;
}

interface QuickReply {
  id: string;
  title: string;
  type: 'TEXT' | 'BUTTONS' | 'LIST' | 'FLOW';
  body: string;
  interactiveData: { footer?: string; buttons?: string[]; buttonLabel?: string; sectionTitle?: string; rows?: Array<{ title: string; description?: string }>; flowId?: string; flowName?: string; cta?: string } | null;
}

interface AgentConversationDetail {
  timezone: string;
  hasOpenWindow: boolean;
  offHoursNow: boolean;
  interactiveListsEnabled: boolean;
  conversation: {
    id: string;
    status: string;
    archivedAt: string | null;
    whatsappBlockedAt: string | null;
    operationalStatus: string;
    source: string;
    aiHandoffAt: string | null;
    aiHandoffReason: string | null;
    aiPausedAt: string | null;
    lastIncomingMessageAt: string | null;
    assignedUser: { name: string } | null;
    whatsappNumber: { displayName: string | null; phoneNumber: string } | null;
    contact: {
      id: string;
      customName: string | null;
      profileName: string | null;
      phone: string;
      optOutAt: string | null;
      tags: Array<{ id: string; name: string; color: string | null }>;
    };
    messages: ConversationMessage[];
  };
  conversations: Array<{ id: string; unreadCount: number; contactName: string; lastMessage: string }>;
  quickReplies: QuickReply[];
}

interface AdvancedConversationData {
  agents?: Array<{ id: string; name: string; status: string }>;
  templates: Array<{ id: string; name: string; language: string; components: unknown }>;
  aiSuggestion: { id: string; body: string; confidence: number; intent: string | null; handoff: boolean; reason: string | null; whatsappFlowId?: string | null; whatsappFlowName?: string | null; whatsappFlowCta?: string | null } | null;
  aiSettings: { enabled: boolean; mode: string; confidenceMin: number };
  guidedFlowRun: { status?: string; flowName?: string; pending?: { text: string; options: string[] } | null; [key: string]: unknown } | null;
  existingLead: { id?: string; name?: string; phone?: string; email?: string | null; interest?: string | null; notes?: string | null } | null;
  interactiveListsEnabled: boolean;
  error: string | null;
  success: string | null;
}

interface TemplateVariableShape { body: number; header: boolean; button: boolean }

function getTemplateVariableShape(components: unknown): TemplateVariableShape {
  const list = Array.isArray(components) ? components as Array<Record<string, unknown>> : [];
  const body = list.find((component) => component['type'] === 'BODY');
  const header = list.find((component) => component['type'] === 'HEADER');
  const buttons = list.find((component) => component['type'] === 'BUTTONS');
  const bodyText = typeof body?.['text'] === 'string' ? body['text'] : '';
  const headerText = header?.['format'] === 'TEXT' && typeof header['text'] === 'string' ? header['text'] : '';
  const buttonList = Array.isArray(buttons?.['buttons']) ? buttons['buttons'] as Array<Record<string, unknown>> : [];
  return {
    body: (bodyText.match(/{{\s*\d+\s*}}/g) || []).length,
    header: /{{\s*\d+\s*}}/.test(headerText),
    button: buttonList.some((button) => typeof button['url'] === 'string' && /{{\s*\d+\s*}}$/.test(button['url'].trim())),
  };
}

interface CallHistoryItem { id: string; direction: 'INBOUND' | 'OUTBOUND'; status: string; startedAt: string; durationSeconds: number | null; error: string | null; }
interface WhatsAppFlowOption { id: string; name: string; }

@Component({
  selector: 'app-agent-conversation-page',
  standalone: true,
  imports: [CallButtonComponent, DatePipe, IconComponent],
  template: `
    @if (loading()) {
      <div class="detail-loading"><span class="spinner"></span>Cargando conversación…</div>
    } @else if (error()) {
      <section class="detail-error" role="alert"><b>!</b><div><h1>No pudimos abrir la conversación</h1><p>{{ error() }}</p><button type="button" class="ui-btn ui-btn-secondary" (click)="retryLoad()">Reintentar</button><a [href]="listUrl()">Volver a la bandeja</a></div></section>
    } @else if (data(); as model) {
      <header class="detail-intro"><a [href]="listUrl()" class="back-link">← Bandeja</a><div class="detail-heading"><span class="detail-avatar">{{ initials(contactName(model)) }}</span><div class="contact-heading"><h1>{{ contactName(model) }}</h1><p>{{ model.conversation.contact.phone }}</p></div><div class="detail-header-badges">@if (model.conversation.whatsappNumber) { <span class="detail-pill number-context"><strong>{{ model.conversation.whatsappNumber.displayName || 'Línea de WhatsApp' }}</strong><small>{{ model.conversation.whatsappNumber.phoneNumber }}</small></span> }<span class="detail-pill" [class.open-pill]="model.conversation.status === 'OPEN'">{{ model.conversation.status === 'OPEN' ? 'Abierta' : 'Cerrada' }}</span>@if (model.conversation.aiHandoffAt) { <span class="detail-pill handoff-pill">IA pidió atención</span> }<ui-call-button [conversationId]="model.conversation.id" [contactName]="contactName(model)" [phone]="model.conversation.contact.phone" [numberName]="model.conversation.whatsappNumber?.displayName || model.conversation.whatsappNumber?.phoneNumber || ''"/></div></div>
      </header>
      <details #callHistoryDetails class="conversation-call-history" (toggle)="loadCallHistory($event)">
        <summary>Historial de llamadas @if (callHistory().length) { <span class="call-history-count">{{ callHistory().length }}</span> }</summary>
        <div class="call-history-body">
          @if (callHistoryLoading()) {
            <p role="status">Cargando historial…</p>
          } @else if (callHistoryError()) {
            <p role="alert">{{ callHistoryError() }}</p>
          } @else {
            @for (call of callHistory(); track call.id) {
              <article>
                <span>{{ call.direction === 'INBOUND' ? 'Entrante' : 'Saliente' }} · {{ callStatus(call.status) }}</span>
                <time>{{ call.startedAt | date:'d MMM, HH:mm':'':'es-MX' }}</time>
                @if (call.durationSeconds) { <small>{{ formatRecordingTime(call.durationSeconds) }}</small> }
              </article>
            } @empty {
              <p>Todavía no hay llamadas registradas.</p>
            }
          }
        </div>
      </details>
      @if (operationNotice()) { <p class="composer-note" role="status">{{ operationNotice() }}</p> }

      <div class="conversation-layout" [class.conversation-expanded]="conversationExpanded()">
        <section class="chat-card">
          <header class="chat-heading"><div><strong>Conversación</strong><small>{{ model.conversation.operationalStatus }}@if (model.offHoursNow) { · Fuera de horario }</small></div><div class="chat-heading-actions"><a class="chat-tool-button" [href]="exportUrl(model)" aria-label="Descargar conversación completa" title="Descargar conversación completa"><ui-icon name="download"/><span>Descargar</span></a><button class="chat-tool-button" type="button" (click)="toggleConversationExpanded()" [attr.aria-label]="conversationExpanded() ? 'Salir de pantalla ampliada' : 'Ampliar conversación'" [title]="conversationExpanded() ? 'Salir de pantalla ampliada' : 'Ampliar conversación'"><ui-icon [name]="conversationExpanded() ? 'minimize' : 'expand'"/><span>{{ conversationExpanded() ? 'Reducir' : 'Ampliar' }}</span></button></div></header>
          @if (isAdmin) { <label class="deleted-toggle"><input type="checkbox" [checked]="showDeleted()" (change)="toggleDeleted($event)"> Mostrar mensajes eliminados</label> }
          <div class="message-thread" #thread tabindex="-1" (scroll)="onThreadScroll($event)">
            @if (model.conversation.messages.length === 0) { <div class="thread-empty">Todavía no hay mensajes en esta conversación.</div> }
            @for (message of model.conversation.messages; track message.id) {
              <div class="message-line" [class.outgoing]="message.direction === 'OUT'">
                <article class="message-bubble" [class.internal-note]="message.isInternalNote" [class.outgoing-bubble]="message.direction === 'OUT' && !message.isInternalNote" [class.deleted-message]="message.deletedAt">
                  @if (message.deletedAt) { <small class="message-label">ELIMINADO</small> }
                  @if (message.isInternalNote) { <small class="message-label">NOTA INTERNA · SOLO EL EQUIPO</small> }
                  @if (message.source === 'AUTOMATIC' && message.aiSuggestionId) { <small class="message-label">RESPUESTA AUTOMÁTICA DE IA</small> }
                  @if (message.interactiveType === 'flow') { <small class="message-label">WHATSAPP FLOW</small> }
                  @if (message.type === 'CONTACT') {
                    <section class="detail-card shared-contact-card" aria-label="Contacto compartido">
                      <small class="contact-share-label">CONTACTO COMPARTIDO</small>
                      @for (contact of sharedContactCards(message.body); track $index) {
                        <div class="shared-contact-entry">
                          <strong>{{ contact.name }}</strong>
                          @if (contact.fields.length) {
                            <dl>@for (field of contact.fields; track $index) { <div><dt>{{ field.label }}</dt><dd>{{ field.value }}</dd></div> }</dl>
                          }
                        </div>
                      }
                      @if (!sharedContactCards(message.body).length) { <p class="shared-contact-empty">WhatsApp no incluyó datos visibles en esta tarjeta.</p> }
                    </section>
                  }
                  @if ((message.mediaId || message.mediaAvailable) && message.mediaScanStatus === 'BLOCKED') { <p class="flow-notice" role="alert">Archivo bloqueado por seguridad. No se puede abrir ni descargar.</p> }
                  @else if ((message.mediaId || message.mediaAvailable) && message.mediaScanStatus === 'ERROR') { <div class="flow-notice" role="status"><span>No se pudo analizar el archivo.</span><button type="button" class="media-link" (click)="analyzeAndOpen(message)">Reintentar análisis</button></div> }
                  @else if ((message.mediaId || message.mediaAvailable) && (message.type === 'IMAGE' || message.type === 'STICKER')) { <button type="button" class="media-preview-button" (click)="openMediaPreview(message)" [attr.aria-label]="'Abrir ' + mediaLabel(message.type)"><img [src]="mediaFileUrl(message)" [alt]="mediaLabel(message.type)" loading="lazy" (load)="setMediaScanStatus(message, 'CLEAN')" (error)="refreshMediaScanStatus(message)"></button> }
                  @else if ((message.mediaId || message.mediaAvailable) && message.mediaScanStatus === 'PENDING') { <div class="flow-notice" role="status"><span>Archivo pendiente de análisis.</span><button type="button" class="media-link" (click)="analyzeAndOpen(message)">Analizar y abrir</button></div> }
                  @else if ((message.mediaId || message.mediaAvailable) && message.type === 'AUDIO') { <div class="audio-message-card"><span class="audio-message-icon"><ui-icon name="audio"/></span><div class="audio-message-content"><strong>{{ message.direction === 'OUT' ? 'Audio enviado' : 'Audio recibido' }}</strong><audio class="audio-player" controls preload="none" [src]="mediaFileUrl(message)" [attr.aria-label]="(message.direction === 'OUT' ? 'Audio enviado · ' : 'Audio recibido · ') + dateLabel(message.createdAt, model.timezone)">Tu navegador no puede reproducir este audio.</audio><a class="media-link" [href]="mediaFileUrl(message) + '?download=1'" download>Descargar audio</a></div></div> }
                  @else if (message.mediaId && message.type === 'VIDEO') { <button type="button" class="media-preview-button media-preview-video" (click)="openMediaPreview(message)" aria-label="Vista previa de video">▶ Ver video</button> }
                  @else if (message.mediaId && message.type === 'DOCUMENT') { <button type="button" class="document-card" (click)="openMediaPreview(message)"><span class="document-icon" aria-hidden="true">▤</span><span><strong>{{ message.body || 'Documento' }}</strong><small>Vista previa</small></span></button> }
                  @else if (message.mediaId) { <button type="button" class="media-link media-preview-link" (click)="openMediaPreview(message)">{{ mediaLabel(message.type) }} · Vista previa</button> }
                  @if (isAdmin && message.mediaId && !message.deletedAt) { <button class="media-delete" type="button" (click)="removeRemoteMedia(message)">Eliminar archivo remoto y copia local</button> }
                  @if (message.direction === 'OUT' && message.replyToMessageId) { @if (replyTargetMessage(model, message); as quoted) { <div class="quoted-message"><strong>Respuesta a · {{ quoted.direction === 'IN' ? 'Cliente' : 'Equipo' }}</strong><span>{{ quoted.body || '[' + mediaLabel(quoted.type) + ']' }}</span></div> } }
                  @if (message.type !== 'CONTACT' && message.body && !((message.mediaId || message.mediaAvailable) && isPlaceholder(message.body))) { <p>{{ message.body }}</p> }
                  @if (message.type !== 'CONTACT' && !message.body && !message.mediaId) { <p>[{{ message.type }}]</p> }
                  @if (message.replyTitle || message.replyId) { <small class="reply-label">Respuesta: {{ message.replyTitle || message.replyId }}</small> }
                  @if (message.interactiveType === 'nfm_reply') { <small class="message-label">RESPUESTA DE WHATSAPP FLOW</small> }
                  @if (message.interactiveType === 'nfm_reply' && message.direction === 'IN' && !message.deletedAt && message.flowResponse.length) { <section class="flow-response" aria-label="Respuestas del formulario"><div class="flow-response-head"><details><summary><span>Ver respuestas del formulario</span><span class="flow-response-count">{{ message.flowResponse.length }}</span></summary><dl>@for (field of message.flowResponse; track field.label) { <div><dt>{{ formatFlowFieldLabel(field.label) }}</dt><dd>{{ field.value || '—' }}</dd></div> }</dl></details><button type="button" class="flow-response-copy" (click)="copyFlowResponse(message)" [attr.aria-label]="flowResponseCopyStatus()?.messageId === message.id ? (flowResponseCopyStatus()?.state === 'copied' ? 'Respuestas copiadas' : 'No se pudo copiar') : 'Copiar respuestas del formulario'"><ui-icon [name]="flowResponseCopyStatus()?.messageId === message.id && flowResponseCopyStatus()?.state === 'copied' ? 'check' : 'copy'" [size]="15"/><span>{{ flowResponseCopyStatus()?.messageId === message.id ? (flowResponseCopyStatus()?.state === 'copied' ? 'Copiado' : 'Reintentar copia') : 'Copiar respuestas' }}</span></button></div>@if (flowResponseCopyStatus()?.messageId === message.id && flowResponseCopyStatus()?.state === 'error') { <p class="flow-response-copy-error" role="alert">No se pudo copiar automáticamente. Inténtalo otra vez o selecciona las respuestas para copiarlas manualmente.</p> }@else if (flowResponseCopyStatus()?.messageId === message.id && flowResponseCopyStatus()?.state === 'copied') { <span class="sr-only" role="status">Respuestas copiadas al portapapeles.</span> }</section> }
                  <footer><span>{{ dateLabel(message.createdAt, model.timezone) }}</span>@if (message.direction === 'OUT' && !message.isInternalNote) { <span [title]="message.status">{{ tick(message.status) }}</span> }@if (message.deletedAt && isAdmin) { <form [action]="restoreUrl(model, message)" method="post"><button type="submit" aria-label="Restaurar mensaje" title="Restaurar mensaje">↶</button></form> }@else if (!message.deletedAt) { <form [action]="deleteUrl(model, message)" method="post"><button type="submit" aria-label="Eliminar mensaje" title="Eliminar mensaje">×</button></form> }</footer>
                  @if (!message.deletedAt && !message.isInternalNote) { <div class="message-actions"><button class="message-actions-toggle" type="button" (click)="toggleMessageMenu(message.id, $event)" [attr.aria-expanded]="openMessageMenuId() === message.id" [attr.aria-label]="'Acciones del mensaje de ' + (message.direction === 'IN' ? 'cliente' : 'equipo')" title="Acciones del mensaje">⋯</button>@if (openMessageMenuId() === message.id) { <div class="message-actions-menu" role="group" [attr.aria-label]="'Acciones del mensaje ' + dateLabel(message.createdAt, model.timezone)">@if (message.direction === 'IN' && message.wamid) { <div class="message-reactions" aria-label="Reaccionar al mensaje">@for (emoji of reactionChoices; track emoji) { <button type="button" [attr.aria-label]="emoji ? 'Reaccionar ' + emoji : 'Quitar reacción'" [title]="emoji ? 'Reaccionar ' + emoji : 'Quitar reacción'" (click)="react(model, message, emoji)">{{ emoji || '×' }}</button> }</div> }@if (canReply(model, message)) { <button type="button" (click)="replyTo(model, message)">Responder</button> }@if (message.body) { <button type="button" (click)="copyMessage(message)">Copiar texto</button> }</div> }</div> }
                  @if (message.errorText) { <small class="message-error">{{ message.errorText }}</small> }
                </article>
              </div>
            }
          </div>
          @if (showJumpToLatest()) { <button type="button" class="jump-latest" (click)="jumpToLatest()" aria-label="Ir al mensaje más reciente"><span aria-hidden="true">↓</span> Ir al último mensaje</button> }
          <div class="composer">
            @if (model.conversation.status === 'OPEN' && !model.conversation.contact.optOutAt) { <nav class="composer-mobile-shortcuts" aria-label="Accesos rápidos del compositor">@if (model.hasOpenWindow) { <button type="button" (click)="openComposerSection('attachments')"><ui-icon name="plus"/>Adjuntar y audio</button> }<button type="button" (click)="openComposerSection('templates')"><ui-icon name="template"/>Plantillas e interactivos</button></nav> }
            <div class="composer-tools">
            @if (model.conversation.contact.optOutAt) {
              <p class="composer-warning danger">Este contacto pidió la baja. No se pueden enviar mensajes.</p>
            } @else if (model.conversation.status !== 'OPEN') {
              <p class="composer-warning">Esta conversación está cerrada.</p>
            } @else if (model.hasOpenWindow) {
              @if (model.quickReplies.length > 0) {
                <div class="quick-replies"><span>Respuestas rápidas</span>@for (reply of model.quickReplies; track reply.id) { @if (reply.type !== 'LIST' || model.interactiveListsEnabled) { <button type="button" (click)="useQuickReply(reply)">{{ reply.title }}@if (reply.type !== 'TEXT') { <small>{{ reply.type === 'BUTTONS' ? ' · botones' : reply.type === 'LIST' ? ' · lista' : ' · Flow' }}</small> }</button> } }</div>
              }
              @if (selectedQuickReply(); as selected) { @if (selected.type === 'BUTTONS') { <form [action]="interactiveUrl(model)" method="post" class="quick-reply-send"><strong>{{ selected.title }}</strong><p>{{ selected.body }}</p><div class="quick-reply-preview">@for (button of selected.interactiveData?.buttons || []; track $index) { <span>{{ button }}</span> }</div><input type="hidden" name="body" [value]="selected.body"><input type="hidden" name="footer" [value]="selected.interactiveData?.footer || ''">@for (button of selected.interactiveData?.buttons || []; track $index) { <input type="hidden" [name]="'button' + ($index + 1)" [value]="button"> }<button type="submit">Enviar botones</button><button type="button" class="quick-reply-cancel" (click)="selectedQuickReply.set(null)">Cancelar</button></form> } @else if (selected.type === 'LIST') { <form [action]="interactiveListUrl(model)" method="post" class="quick-reply-send"><strong>{{ selected.title }}</strong><p>{{ selected.body }}</p><div class="quick-reply-preview"><span>{{ selected.interactiveData?.buttonLabel }}</span><small>{{ selected.interactiveData?.rows?.length || 0 }} opciones</small></div><input type="hidden" name="body" [value]="selected.body"><input type="hidden" name="footer" [value]="selected.interactiveData?.footer || ''"><input type="hidden" name="buttonLabel" [value]="selected.interactiveData?.buttonLabel || ''"><input type="hidden" name="sectionTitle" [value]="selected.interactiveData?.sectionTitle || ''">@for (row of selected.interactiveData?.rows || []; track $index) { <input type="hidden" name="rowTitle" [value]="row.title"><input type="hidden" name="rowDescription" [value]="row.description || ''"> }<button type="submit">Enviar lista</button><button type="button" class="quick-reply-cancel" (click)="selectedQuickReply.set(null)">Cancelar</button></form> } @else if (selected.type === 'FLOW') { <form class="quick-reply-send" (submit)="sendQuickReplyFlow($event, selected, model)"><strong>{{ selected.title }}</strong><p>{{ selected.body }}</p><div class="quick-reply-preview"><span>WhatsApp Flow · {{ selected.interactiveData?.flowName || 'referencia guardada' }}</span><small>Botón: {{ selected.interactiveData?.cta || 'Continuar' }}</small></div>@if (quickReplyFlowError()) { <p class="flow-notice" role="alert">{{ quickReplyFlowError() }}</p> }<button type="submit" [disabled]="sendingQuickReplyFlow()">{{ sendingQuickReplyFlow() ? 'Enviando Flow…' : 'Enviar Flow' }}</button><button type="button" class="quick-reply-cancel" [disabled]="sendingQuickReplyFlow()" (click)="selectedQuickReply.set(null)">Cancelar</button></form> } }
              <p class="composer-note">La ventana de atención de 24 horas está abierta.</p>
              <details class="composer-actions" data-composer-section="attachments">
                <summary>Adjuntar audio, archivos y más acciones</summary>
                <div class="composer-action-list">
              <form [action]="mediaUrl(model)" method="post" enctype="multipart/form-data" class="upload-form">
                <input type="file" name="file" required aria-label="Archivo para enviar">
                <input type="text" name="caption" maxlength="1024" placeholder="Texto opcional">
                <button type="submit">Adjuntar</button>
              </form>
              <form class="sticker-send-form" (submit)="sendSticker($event, model)">
                <label class="sticker-file-button"><ui-icon name="image"/><span>Elegir sticker</span><input #stickerInput type="file" accept="image/webp,.webp" aria-label="Elegir sticker WebP" (change)="selectSticker($event)"></label>
                @if (stickerFile(); as file) { <span class="sticker-file-name" [title]="file.name">{{ file.name }} · {{ stickerSize(file) }}</span> }
                <button type="submit" [disabled]="!stickerFile() || sendingSticker()"><ui-icon [name]="sendingSticker() ? 'clock' : 'send'"/><span>{{ sendingSticker() ? 'Enviando…' : 'Enviar sticker' }}</span></button>
                <small>WebP estático · máximo 100 KB</small>
              </form>
              @if (recentStickers().length) {
                <section class="sticker-recent-picker" aria-label="Stickers recientes de esta conversación">
                  <div class="sticker-recent-heading"><strong>Stickers recientes</strong><small>{{ recentStickers().length }} en esta conversación</small></div>
                  <div class="sticker-recent-grid" role="group" aria-label="Selecciona un sticker reciente">
                    @for (sticker of recentStickers(); track sticker.id) {
                      <button type="button" class="sticker-recent-item" [class.is-selected]="selectedStickerId() === sticker.id" (click)="selectedStickerId.set(sticker.id)" [attr.aria-label]="'Seleccionar sticker ' + dateLabel(sticker.createdAt, model.timezone)" [attr.aria-pressed]="selectedStickerId() === sticker.id" [disabled]="sendingSticker()">
                        <img [src]="mediaFileUrl(sticker)" alt="" loading="lazy">
                        <small>{{ dateLabel(sticker.createdAt, model.timezone) }}</small>
                      </button>
                    }
                  </div>
                  @if (selectedRecentSticker(); as sticker) { <div class="sticker-recent-selection"><span>Sticker seleccionado · {{ dateLabel(sticker.createdAt, model.timezone) }}</span><button type="button" (click)="sendRecentSticker(model)" [disabled]="sendingSticker()"><ui-icon [name]="sendingSticker() ? 'clock' : 'send'"/><span>{{ sendingSticker() ? 'Enviando…' : 'Enviar sticker' }}</span></button></div> }
                </section>
              }
              @if (stickerError()) { <p class="composer-warning danger" role="alert">{{ stickerError() }}</p> }
              <section class="voice-recorder" aria-label="Nota de voz" aria-live="polite">
                @if (recording()) {
                  <div class="voice-recording-state"><span class="recording-indicator"><i></i></span><div><strong>Grabando nota de voz</strong><small>{{ formatRecordingTime(recordingSeconds()) }} · Máximo 3:00</small></div><button type="button" class="voice-stop" (click)="stopVoiceRecording()"><ui-icon name="check"/><span>Listo</span></button></div>
                } @else if (voicePreviewUrl()) {
                  <div class="voice-preview-state"><div class="voice-preview-heading"><span class="voice-audio-icon"><ui-icon name="audio"/></span><div><strong>Vista previa</strong><small>{{ formatRecordingTime(recordingSeconds()) }} · Solo se enviará cuando pulses enviar</small></div></div><audio controls [src]="voicePreviewUrl()" aria-label="Escuchar nota de voz antes de enviarla"></audio><div class="voice-preview-actions"><button type="button" class="voice-discard" [disabled]="sendingVoice()" (click)="discardVoiceRecording()">Descartar</button><button type="button" class="voice-send" [disabled]="sendingVoice()" (click)="sendVoiceNote(model)"><ui-icon [name]="sendingVoice() ? 'clock' : 'send'"/><span>{{ sendingVoice() ? 'Enviando…' : 'Enviar audio' }}</span></button></div></div>
                } @else {
                  <div class="voice-idle-state"><div><span class="voice-audio-icon"><ui-icon name="audio"/></span><span><strong>Nota de voz</strong><small>Graba hasta 3 minutos</small></span></div><button type="button" class="voice-start" (click)="startVoiceRecording()"><ui-icon name="plus"/><span>Grabar</span></button></div>
                }
                @if (voiceError()) { <small role="alert">{{ voiceError() }}</small> }
              </section>
                </div>
              </details>
            } @else {
              <p class="composer-warning">La ventana de 24 horas está cerrada. Usa una plantilla aprobada para reabrirla.</p>
            }
            <details class="composer-actions" data-composer-section="templates">
              <summary>Plantillas y mensajes interactivos</summary>
              <div class="composer-action-list">
            @if (advanced(); as tools) { @if (tools.templates.length > 0 && model.conversation.status === 'OPEN' && !model.conversation.contact.optOutAt) {
              <form [action]="templateUrl(model)" method="post" class="send-form advanced-form"><strong>Enviar plantilla aprobada</strong><select name="templateId" required [value]="selectedTemplateId()" (change)="selectTemplate($event)"><option value="">Selecciona una plantilla</option>@for (template of tools.templates; track template.id) { <option [value]="template.id">{{ template.name }} · {{ template.language }}</option> }</select>
                @if (selectedTemplate(); as template) {
                  @if (templateShape(template).body > 3) { <p class="template-variable-warning" role="alert">Esta plantilla pide más variables en el cuerpo de las que Margarita permite enviar desde aquí. No se puede enviar desde el panel.</p> }
                  @if (templateShape(template).body > 0 || templateShape(template).header || templateShape(template).button) {
                    <fieldset class="template-variable-fields" [disabled]="templateShape(template).body > 3"><legend>Completa los datos que pide la plantilla</legend>
                      @for (index of templateBodyIndexes(template); track index) { <label>Variable {{ index + 1 }} · cuerpo<input [name]="'variable' + (index + 1)" required [attr.aria-label]="'Variable ' + (index + 1) + ' del cuerpo'" [placeholder]="'Valor para {{' + (index + 1) + '}}'"></label> }
                      @if (templateShape(template).header) { <label>Variable del encabezado<input name="headerVariable" required placeholder="Texto del encabezado"></label> }
                      @if (templateShape(template).button) { <label>Variable del botón con enlace<input name="buttonVariable" required placeholder="Valor del enlace"></label> }
                    </fieldset>
                  } @else { <p class="template-no-variables">Esta plantilla no necesita variables de texto.</p> }
                }
                <button type="submit" [disabled]="!!selectedTemplate() && templateShape(selectedTemplate()!).body > 3">Enviar plantilla</button></form>
            } @else if (!model.hasOpenWindow && model.conversation.status === 'OPEN' && !model.conversation.contact.optOutAt) { <p class="composer-note">No hay plantillas aprobadas para esta línea. Verifica las plantillas de la WABA asociada al número.</p> } }
            @if (advanced(); as tools) { @if (model.hasOpenWindow && model.conversation.status === 'OPEN' && !model.conversation.contact.optOutAt) {
              <details class="detail-card interactive-tools"><summary>Mensajes interactivos</summary><form [action]="interactiveUrl(model)" method="post" class="advanced-form"><strong>Enviar botones rápidos</strong><textarea name="body" required maxlength="1024" placeholder="Texto del mensaje"></textarea><input name="footer" maxlength="60" placeholder="Pie (opcional)"><input name="button1" maxlength="20" placeholder="Botón 1"><input name="button2" maxlength="20" placeholder="Botón 2 (opcional)"><input name="button3" maxlength="20" placeholder="Botón 3 (opcional)"><button type="submit">Enviar botones</button></form>
                @if (tools.interactiveListsEnabled) { <form [action]="interactiveListUrl(model)" method="post" class="advanced-form"><strong>Enviar lista de opciones</strong><textarea name="body" required maxlength="1024" placeholder="Texto del mensaje"></textarea><input name="footer" maxlength="60" placeholder="Pie (opcional)"><input name="buttonLabel" required maxlength="20" placeholder="Botón que abre la lista"><input name="sectionTitle" maxlength="24" placeholder="Título de sección">@for (index of listRows; track index) { <input name="rowTitle" maxlength="24" [placeholder]="'Opción ' + (index + 1)"><input name="rowDescription" maxlength="72" placeholder="Descripción (opcional)"> }<button type="submit">Enviar lista</button></form> }
                <section class="whatsapp-flow-tool"><button type="button" class="flow-toggle" (click)="toggleWhatsAppFlows(model)">{{ flowComposerOpen() ? 'Cerrar WhatsApp Flows' : 'Enviar WhatsApp Flow' }}</button>
                  @if (flowComposerOpen()) { @if (flowNotice()) { <p class="flow-notice" role="alert">{{ flowNotice() }}</p> } @if (flowListLoading()) { <p role="status">Buscando Flows publicados…</p> } @else if (whatsappFlows().length) { <form class="advanced-form" (submit)="sendWhatsAppFlow($event, model)"><strong>Formulario interactivo de Meta</strong><select required [value]="selectedWhatsAppFlowId()" (change)="selectWhatsAppFlow($event)"><option value="">Selecciona un Flow publicado</option>@for (flow of whatsappFlows(); track flow.id) { <option [value]="flow.id">{{ flow.name }}</option> }</select><textarea required maxlength="1024" name="body" placeholder="Texto que verá el cliente"></textarea><input required maxlength="30" name="cta" value="Continuar" aria-label="Texto del botón del Flow"><input maxlength="60" name="footer" placeholder="Pie opcional"><button type="submit" [disabled]="sendingWhatsAppFlow()">{{ sendingWhatsAppFlow() ? 'Enviando…' : 'Enviar Flow' }}</button></form> } @else if (!flowNotice()) { <p>No hay WhatsApp Flows publicados y compatibles con el chat para esta cuenta.</p> } }
                </section>
              </details>
            } }
                </div>
              </details>
            </div>
            @if (!model.conversation.contact.optOutAt && model.conversation.status === 'OPEN' && model.hasOpenWindow) {
              <form [action]="messageUrl(model)" method="post" class="send-form">
                <input type="hidden" name="contextMessageId" [value]="replyTarget()?.id || ''">
                @if (replyTarget(); as target) { <div class="reply-composer"><div><strong>Respondiendo a · {{ target.author }}</strong><span>{{ target.excerpt }}</span></div><button type="button" (click)="replyTarget.set(null)" aria-label="Cancelar respuesta citada" title="Cancelar respuesta citada">×</button></div> }
                <div class="message-compose-field">
                  <div class="compose-toolbar"><button type="button" class="emoji-toggle" (click)="emojiTrayOpen.set(!emojiTrayOpen())" [attr.aria-expanded]="emojiTrayOpen()" aria-label="Insertar emoji" title="Insertar emoji">☺</button>@if (emojiTrayOpen()) { <div class="emoji-tray" role="group" aria-label="Selecciona un emoji">@for (emoji of emojiChoices; track emoji) { <button type="button" (click)="insertEmoji(emoji)" [attr.aria-label]="'Insertar ' + emoji">{{ emoji }}</button> }</div> }</div>
                  <textarea #messageInput name="body" required maxlength="4000" rows="2" [value]="draft()" (input)="setDraft($event)" (keydown.escape)="emojiTrayOpen.set(false)" placeholder="Escribe un mensaje" aria-label="Mensaje para el contacto"></textarea>
                </div>
                <button type="submit">Enviar mensaje</button>
              </form>
            }
          </div>
        </section>

        <aside class="detail-aside">
          <section class="detail-card"><h2>Datos del contacto</h2><dl><div><dt>Nombre</dt><dd>{{ contactName(model) }}</dd></div><div><dt>Teléfono</dt><dd>{{ model.conversation.contact.phone }}</dd></div><div><dt>Estado</dt><dd>{{ model.conversation.status === 'OPEN' ? 'Abierta' : 'Cerrada' }}</dd></div><div><dt>Origen</dt><dd>{{ model.conversation.source }}</dd></div><div><dt>Agente</dt><dd>{{ model.conversation.assignedUser?.name || 'Sin asignar' }}</dd></div></dl></section>
          <details class="detail-card media-library"><summary><span>Archivos</span><small>{{ mediaMessages().length }}</small></summary><div class="media-library-grid">@if (mediaMessages().length === 0) { <p class="no-tags">Sin archivos en esta conversación.</p> }@for (item of mediaMessages(); track item.id) { @if (item.type === 'IMAGE' || item.type === 'STICKER') { <button type="button" class="media-library-item media-library-image" (click)="openMediaPreview(item)" [attr.aria-label]="'Abrir ' + mediaLabel(item.type)"><img [src]="mediaFileUrl(item)" [alt]="mediaLabel(item.type)" loading="lazy"></button> } @else { <a class="media-library-item media-library-file" [href]="mediaFileUrl(item)" target="_blank" rel="noopener"><span>{{ mediaLabel(item.type) }}</span><small>{{ item.body || 'Abrir archivo' }}</small></a> } }</div></details>
          <section class="detail-card contact-block-card"><h2>Bloqueo en WhatsApp</h2>@if (model.conversation.whatsappBlockedAt) { <p class="blocked-contact-status" role="status">Contacto bloqueado en WhatsApp. El equipo no recibirá sus mensajes.</p><button type="button" class="unblock-contact-button" (click)="setContactBlocked(model, false)">Desbloquear contacto</button> } @else { <p>Impide que este número envíe mensajes a tu cuenta de WhatsApp Business. Es distinto de la baja interna.</p><button type="button" class="block-contact-button" (click)="setContactBlocked(model, true)">Bloquear contacto</button> }</section>
          @if (isAdmin && advanced(); as tools) { <section class="detail-card"><h2>Asignación</h2><form [action]="assignUrl(model)" method="post" class="advanced-form"><select name="agentId"><option value="">Sin asignar</option>@for (agent of tools.agents || []; track agent.id) { <option [value]="agent.id" [selected]="model.conversation.assignedUser?.name === agent.name">{{ agent.name }} · {{ agent.status }}</option> }</select><button type="submit">Guardar asignación</button></form></section> }
          <details class="detail-actions">
            <summary>Más acciones</summary>
            <div class="detail-action-list">
          @if (isAdmin) { <section class="detail-card keyword-rules-card"><div class="keyword-rules-heading"><span aria-hidden="true"><ui-icon name="refresh"/></span><div><h2>Probar reglas por palabra</h2><p>Reinicia la elegibilidad de este chat. Confirma el aviso y después envía un mensaje nuevo desde el teléfono del cliente. La bienvenida no cambia.</p></div></div>@if (advanced(); as tools) { @if (tools.success === 'keyword_rules_reset') { <p class="keyword-rules-result" role="status">Prueba reiniciada. Ya puedes enviar el mensaje de prueba.</p> } @if (tools.error === 'keyword_rules_reset') { <p class="keyword-rules-result is-error" role="alert">No se pudo reiniciar la prueba. Vuelve a intentarlo.</p> } }<form [action]="keywordRulesResetUrl(model)" method="post" (submit)="confirmResetKeywordRules($event)"><button type="submit" class="keyword-rules-button"><ui-icon name="refresh"/><span>Reiniciar prueba de reglas</span></button></form></section> }
          <section class="detail-card"><h2>Nota interna</h2><p class="internal-copy">Solo la ve el equipo; no se envía al cliente.</p><form [action]="localMessageUrl(model)" method="post" class="note-form"><textarea name="body" required maxlength="4000" rows="3" placeholder="Agrega una nota para el equipo"></textarea><button type="submit">Guardar nota</button></form></section>
          <section class="detail-card"><h2>Etiquetas</h2>@if (model.conversation.contact.tags.length === 0) { <p class="no-tags">Sin etiquetas</p> }<div class="tag-list">@for (tag of model.conversation.contact.tags; track tag.id) { <span [style.backgroundColor]="tag.color || '#34836a'">{{ tag.name }}</span> }</div>@if (isAdmin) { <a class="tag-edit-link" [href]="'/panel/admin/contacts/' + model.conversation.contact.id">Editar etiquetas</a> }</section>
          @if (model.conversation.aiHandoffAt || model.conversation.aiPausedAt) { <section class="detail-card ai-note"><h2>Atención de IA</h2>@if (model.conversation.aiHandoffAt) { <p>La IA pidió atención humana.</p>@if (model.conversation.aiHandoffReason) { <small>{{ model.conversation.aiHandoffReason }}</small> } }@if (model.conversation.aiPausedAt) { <p>La IA está pausada en esta conversación.</p> }</section> }
          @if (model.conversation.status === 'OPEN') { <form [action]="closeUrl(model)" method="post"><button class="close-button" type="submit">Cerrar conversación</button></form> }
          @if (isAdmin && model.conversation.status !== 'OPEN') { <form [action]="reopenUrl(model)" method="post"><button class="close-button reopen-button" type="submit">Reabrir conversación</button></form> }
          @if (advanced(); as tools) {
            @if (tools.success) { <p class="advanced-notice">{{ advancedSuccessText(tools.success) }}</p> }
            @if (tools.error) { <p class="advanced-error">{{ advancedErrorText(tools.error) }}</p> }
            @if (tools.aiSuggestion) { <section class="detail-card"><h2>Sugerencia de IA</h2><p>{{ tools.aiSuggestion.body }}</p>@if (!tools.aiSuggestion.handoff && tools.aiSuggestion.whatsappFlowId && tools.aiSuggestion.whatsappFlowCta) { <p class="internal-copy">Incluye el Flow «{{ tools.aiSuggestion.whatsappFlowName || 'WhatsApp Flow' }}» con el botón «{{ tools.aiSuggestion.whatsappFlowCta }}».</p><form [action]="aiSendFlowUrl(model, tools.aiSuggestion.id)" method="post" (submit)="confirmAiFlowSend($event)"><button type="submit">Enviar respuesta + Flow</button></form> }<form [action]="aiUseUrl(model, tools.aiSuggestion.id)" method="post"><button type="submit">Usar sugerencia como texto</button></form><form [action]="aiDiscardUrl(model, tools.aiSuggestion.id)" method="post"><button type="submit">Descartar</button></form></section> }
            <section class="detail-card"><h2>{{ tools.existingLead ? 'Lead vinculado' : 'Crear lead' }}</h2>
              @if (tools.existingLead) { <p>Este contacto ya está registrado como lead. Puedes actualizar sus datos.</p> }
              <form [action]="leadUrl(model)" method="post" class="advanced-form">
                <input name="name" required [value]="tools.existingLead?.name || contactName(model)" placeholder="Nombre">
                <input name="phone" required [value]="tools.existingLead?.phone || model.conversation.contact.phone" placeholder="Teléfono">
                <input name="email" type="email" [value]="tools.existingLead?.email || ''" placeholder="Correo">
                <input name="interest" [value]="tools.existingLead?.interest || ''" placeholder="Interés">
                <textarea name="notes" maxlength="4000" [value]="tools.existingLead?.notes || ''" placeholder="Comentarios sobre la conversación"></textarea>
                <button type="submit">{{ tools.existingLead ? 'Guardar cambios' : 'Guardar lead' }}</button>
              </form>
            </section>
            @if (tools.guidedFlowRun) { <section class="detail-card"><h2>Flujo guiado · {{ tools.guidedFlowRun.flowName }}</h2><p>{{ tools.guidedFlowRun.status === 'ACTIVE' ? 'En curso' : 'Completado' }}</p>@if (tools.guidedFlowRun.pending; as pending) { <p>{{ pending.text }}</p>@for (option of pending.options; track option) { <small>{{ option }} · </small> }<form [action]="guidedFlowApproveUrl(model)" method="post"><button type="submit">Aprobar y enviar</button></form> }@if (tools.guidedFlowRun.status === 'ACTIVE') { <form [action]="guidedFlowEndUrl(model)" method="post"><button type="submit">Terminar flujo</button></form> }</section> }
            @if (tools.aiSettings.enabled) { <section class="detail-card"><h2>Asistencia de IA</h2>@if (model.conversation.aiPausedAt) { <form [action]="aiResumeUrl(model)" method="post"><button type="submit">Reanudar IA</button></form> } @else { <form [action]="aiPauseUrl(model)" method="post"><button type="submit">Pausar IA</button></form> }</section> }
            @if (isAdmin) { <section class="detail-card purge-card"><h2>Zona de riesgo</h2><p>Archiva la conversación para ocultarla de la bandeja, borra solo sus archivos o elimina la conversación definitivamente. Para confirmar el borrado escribe BORRAR.</p>@if (model.conversation.archivedAt) { <form [action]="unarchiveUrl(model)" method="post"><button type="submit" class="secondary-button">Desarchivar conversación</button></form> } @else { <form [action]="archiveUrl(model)" method="post"><button type="submit" class="secondary-button">Archivar conversación</button></form> }<form [action]="clearMediaUrl(model)" method="post" class="advanced-form" (submit)="confirmClearMedia($event)"><button type="submit">Borrar archivos de esta conversación</button></form><form [action]="purgeUrl(model)" method="post" class="advanced-form" (submit)="confirmPurge($event)"><input name="confirm" required autocomplete="off" placeholder="BORRAR"><button type="submit">Borrar todo el chat</button></form><form [action]="deleteConversationUrl(model)" method="post" class="advanced-form" (submit)="confirmDeleteConversation($event)"><input name="confirm" required autocomplete="off" placeholder="BORRAR"><button type="submit">Eliminar conversación definitivamente</button></form></section> }
          }
            </div>
          </details>
        </aside>
      </div>
      @if (mediaPreview(); as preview) {
        <dialog #mediaDialog class="conversation-media-viewer" [attr.aria-label]="'Vista previa de ' + preview.label" [attr.aria-keyshortcuts]="preview.type === 'IMAGE' || preview.type === 'STICKER' ? 'Escape ArrowLeft ArrowRight + - 0' : 'Escape'" (close)="onMediaDialogClose()" (click)="onMediaDialogClick($event)">
          <header><div><strong>{{ preview.label }}</strong><small>{{ mediaPreviewPosition() }}</small></div><button type="button" autofocus (click)="closeMediaPreview()" aria-label="Cerrar vista previa">×</button></header>
          <div class="conversation-media-stage">
            @if (preview.type === 'IMAGE' || preview.type === 'STICKER') {
              @if (previewImages().length > 1) { <button type="button" class="media-nav media-prev" (click)="previousMedia()" aria-label="Imagen anterior" title="Imagen anterior · ←">‹</button><button type="button" class="media-nav media-next" (click)="nextMedia()" aria-label="Imagen siguiente" title="Imagen siguiente · →">›</button> }
              <img [src]="preview.url" [alt]="preview.label" [style.transform]="'translate(' + mediaX() + 'px, ' + mediaY() + 'px) scale(' + mediaZoom() + ')'" (wheel)="onMediaWheel($event)" (dblclick)="onMediaDoubleClick()" (pointerdown)="onMediaPointerDown($event)" (pointermove)="onMediaPointerMove($event)" (pointerup)="onMediaPointerUp($event)" (pointercancel)="onMediaPointerUp($event)">
            } @else if (preview.type === 'VIDEO') { <video controls preload="metadata" [src]="preview.url">Tu navegador no puede reproducir este video.</video> }
            @else if (preview.type === 'AUDIO') { <audio controls preload="none" [src]="preview.url">Tu navegador no puede reproducir este audio.</audio> }
            @else if (preview.type === 'DOCUMENT') { <iframe [attr.src]="preview.url" [title]="'Documento: ' + preview.label"></iframe> }
            @else { <p>Este tipo de archivo no tiene vista previa integrada.</p> }
          </div>
          <footer>
            @if (preview.type === 'IMAGE' || preview.type === 'STICKER') { <button type="button" (click)="zoomOut()" [disabled]="mediaZoom() <= 1" aria-label="Alejar imagen" title="Alejar imagen · −">−</button><button type="button" class="media-zoom-value" (click)="resetZoom()" title="Restablecer zoom · 0">{{ zoomPercent() }}%</button><button type="button" (click)="zoomIn()" [disabled]="mediaZoom() >= 4" aria-label="Acercar imagen" title="Acercar imagen · +">+</button> }
            @if (preview.type === 'IMAGE' || preview.type === 'STICKER') { <small class="media-touch-hint">Desliza arriba o abajo para recorrer · pellizca o usa +/− para ampliar</small> }
            @if (preview.type === 'DOCUMENT') { <a [href]="preview.url" target="_blank" rel="noopener">Abrir en otra pestaña</a> }
            <a [href]="preview.url + '?download=1'" download>Descargar archivo</a>
          </footer>
        </dialog>
      }
    }
  `,
  styleUrl: './agent-conversation.page.css',
})
export class AgentConversationPage implements OnDestroy {
  private readonly confirmDialog=inject(ConfirmDialogService);
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly data = signal<AgentConversationDetail | null>(null);
  protected readonly error = signal('');
  protected readonly operationNotice = signal('');
  protected readonly openMessageMenuId = signal('');
  protected readonly replyTarget = signal<{ id: string; author: string; excerpt: string } | null>(null);
  protected readonly callHistory = signal<CallHistoryItem[]>([]);
  protected readonly callHistoryLoading = signal(false);
  protected readonly callHistoryError = signal('');
  protected readonly selectedQuickReply = signal<QuickReply | null>(null);
  protected readonly sendingQuickReplyFlow = signal(false);
  protected readonly quickReplyFlowError = signal('');
  protected readonly whatsappFlows = signal<WhatsAppFlowOption[]>([]);
  protected readonly selectedWhatsAppFlowId = signal('');
  protected readonly flowComposerOpen = signal(false);
  protected readonly flowListLoading = signal(false);
  protected readonly sendingWhatsAppFlow = signal(false);
  protected readonly flowNotice = signal('');
  protected readonly flowResponseCopyStatus = signal<{ messageId: string; state: 'copied' | 'error' } | null>(null);
  protected readonly loading = signal(true);
  protected readonly draft = signal('');
  protected readonly emojiTrayOpen = signal(false);
  protected readonly stickerFile = signal<File | null>(null);
  protected readonly selectedStickerId = signal('');
  protected readonly recentStickers = computed(() => (this.data()?.conversation.messages || [])
    .filter((message) => message.type === 'STICKER' && Boolean(message.mediaId) && !message.deletedAt && ['CLEAN', 'NOT_REQUIRED'].includes(message.mediaScanStatus || ''))
    .slice(-30)
    .reverse());
  protected readonly selectedRecentSticker = computed(() => this.recentStickers().find((message) => message.id === this.selectedStickerId()) || null);
  protected readonly sendingSticker = signal(false);
  protected readonly stickerError = signal('');
  protected readonly emojiChoices = ['😊', '👋', '👍', '❤️', '🙏', '✨', '🎉', '📍', '✅', '🤝', '😍', '🙌', '☀️', '🌿', '💬', '💚', '😉', '😄', '🤗', '👌', '📦', '🛍️', '🚚', '💡', '⭐', '😃', '🥳', '💐', '☕', '📅'];
  protected readonly advanced = signal<AdvancedConversationData | null>(null);
  protected readonly selectedTemplateId = signal('');
  protected readonly selectedTemplate = computed(() => this.advanced()?.templates.find((template) => template.id === this.selectedTemplateId()) || null);
  protected readonly showDeleted = signal(false);
  protected readonly recording = signal(false);
  protected readonly recordingSeconds = signal(0);
  protected readonly voicePreviewUrl = signal('');
  protected readonly voiceError = signal('');
  protected readonly sendingVoice = signal(false);
  protected readonly showJumpToLatest = signal(false);
  protected readonly conversationExpanded = signal(false);
  protected readonly mediaPreview = signal<{ url: string; label: string; type: string; id: string } | null>(null);
  protected readonly mediaPreviewIndex = signal(0);
  protected readonly mediaZoom = signal(1);
  protected readonly mediaX = signal(0);
  protected readonly mediaY = signal(0);
  protected readonly mediaDragging = signal(false);
  private readonly mediaPointers = new Map<number, { x: number; y: number }>();
  private mediaStart = { x: 0, y: 0, offsetX: 0, offsetY: 0 };
  private pinchStartDistance = 0;
  private pinchStartZoom = 1;
  private mediaMoved = false;
  private mediaPreviewOpener: HTMLElement | null = null;
  protected readonly listRows = Array.from({ length: 10 }, (_, index) => index);
  protected readonly reactionChoices = ['👍', '❤️', '😂', '😮', '😢', '🙏', ''];
  @ViewChild('thread') private thread?: ElementRef<HTMLDivElement>;
  @ViewChild('mediaDialog') private mediaDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('messageInput') private messageInput?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('stickerInput') private stickerInput?: ElementRef<HTMLInputElement>;
  @ViewChild('callHistoryDetails') private callHistoryDetails?: ElementRef<HTMLDetailsElement>;
  private readonly id: string;
  protected readonly isAdmin = window.location.pathname.startsWith('/panel/admin/conversations/');
  private readonly socket = window.io?.({ withCredentials: true });
  private connectedBefore = false;
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private recordedChunks: Blob[] = [];
  private recordedVoice: Blob | null = null;
  private recordingTimer: number | null = null;
  private recordingStartedAt = 0;
  private discardOnStop = false;
  private typingTimer: number | null = null;
  private flowResponseCopyTimer: number | null = null;
  private lastTypingAt = 0;
  private hasInitialScroll = false;
  private shouldStickToBottom = true;
  private callHistoryRequest: Promise<void> | null = null;
  private readonly refreshTimer = window.setInterval(() => {
    if (!this.socket?.connected) void this.load(false);
  }, 20000);
  private readonly updateConversationViewport = (): void => {
    const height = window.visualViewport?.height || window.innerHeight;
    document.documentElement.style.setProperty('--conversation-visual-height', `${height}px`);
  };

  constructor(route: ActivatedRoute) {
    this.updateConversationViewport();
    window.visualViewport?.addEventListener('resize', this.updateConversationViewport);
    window.addEventListener('resize', this.updateConversationViewport);
    this.id = route.snapshot.paramMap.get('id') || '';
    this.showDeleted.set(new URLSearchParams(window.location.search).get('deleted') === '1');
    this.socket?.on('connect', () => {
      if (this.connectedBefore) void this.load(false);
      this.connectedBefore = true;
    });
    for (const eventName of ['conversation:message', 'conversation:assigned', 'conversation:ai-paused', 'conversation:ai-resumed', 'conversation:ai-handoff']) {
      this.socket?.on(eventName, (payload) => {
        const event = payload as { conversationId?: string } | undefined;
        if (event?.conversationId === this.id) void this.load(false);
      });
    }
    void this.load();
  }

  ngOnDestroy(): void {
    document.body.classList.remove('conversation-expanded-open');
    this.closeMediaPreview();
    window.clearInterval(this.refreshTimer);
    if (this.typingTimer !== null) window.clearTimeout(this.typingTimer);
    if (this.flowResponseCopyTimer !== null) window.clearTimeout(this.flowResponseCopyTimer);
    if (this.recordingTimer !== null) window.clearInterval(this.recordingTimer);
    window.visualViewport?.removeEventListener('resize', this.updateConversationViewport);
    window.removeEventListener('resize', this.updateConversationViewport);
    document.documentElement.style.removeProperty('--conversation-visual-height');
    this.mediaStream?.getTracks().forEach((track) => track.stop());
    if (this.voicePreviewUrl()) URL.revokeObjectURL(this.voicePreviewUrl());
    this.socket?.disconnect();
  }

  protected contactName(model: AgentConversationDetail): string {
    const contact = model.conversation.contact;
    return contact.customName || contact.profileName || contact.phone;
  }

  protected sharedContactCards(body: string | null): SharedContactCard[] {
    if (!body) return [];

    return body.split(/\n\s*\n/).map((block, index) => {
      const fields = block.split('\n').map((line) => {
        const separator = line.indexOf(':');
        return separator < 0
          ? null
          : { label: line.slice(0, separator).trim(), value: line.slice(separator + 1).trim() };
      }).filter((field): field is { label: string; value: string } => Boolean(field?.value));
      const name = fields.find((field) => field.label === 'Nombre')?.value
        || fields.find((field) => field.label.startsWith('Contacto'))?.label
        || (fields.length ? `Contacto ${index + 1}` : '');

      return { name, fields: fields.filter((field) => field.label !== 'Nombre' && !field.label.startsWith('Contacto')) };
    }).filter((contact) => contact.name || contact.fields.length);
  }

  protected initials(name: string): string {
    return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }

  protected formatFlowFieldLabel(label: string): string {
    const readable = label.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!readable) return 'Respuesta';
    return readable.charAt(0).toLocaleUpperCase('es-MX') + readable.slice(1);
  }

  protected async copyFlowResponse(message: ConversationMessage): Promise<void> {
    if (!message.flowResponse.length) return;
    const content = [
      'Respuestas del formulario',
      ...message.flowResponse.map((field) => `${this.formatFlowFieldLabel(field.label)}:\n${(field.value || '—').replace(/\r\n?/g, '\n').trim() || '—'}`),
    ].join('\n\n');
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(content); copied = true; } catch { copied = false; }
      }
      if (!copied) {
        const textarea = document.createElement('textarea');
        textarea.value = content;
        textarea.setAttribute('readonly', '');
        textarea.setAttribute('aria-hidden', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.style.pointerEvents = 'none';
        try {
          document.body.appendChild(textarea);
          textarea.select();
          copied = document.execCommand('copy');
        } finally { textarea.remove(); }
      }
    } catch { copied = false; }
    this.flowResponseCopyStatus.set({ messageId: message.id, state: copied ? 'copied' : 'error' });
    if (this.flowResponseCopyTimer !== null) window.clearTimeout(this.flowResponseCopyTimer);
    if (copied) {
      this.flowResponseCopyTimer = window.setTimeout(() => {
        this.flowResponseCopyStatus.set(null);
        this.flowResponseCopyTimer = null;
      }, 2500);
    }
  }

  protected useQuickReply(reply: QuickReply): void {
    if (reply.type === 'TEXT') { this.draft.set(reply.body); this.selectedQuickReply.set(null); return; }
    if (reply.type === 'FLOW' && (!reply.interactiveData?.flowId || !reply.interactiveData.cta)) { this.operationNotice.set('Esta respuesta rápida no tiene una referencia válida a un Flow. Pide a administración que la revise.'); return; }
    if (reply.type === 'LIST' && this.data() && !this.data()?.interactiveListsEnabled) { this.operationNotice.set('Las listas interactivas están desactivadas para este espacio.'); return; }
    this.operationNotice.set('');
    this.quickReplyFlowError.set('');
    this.selectedQuickReply.set(reply);
  }
  protected openComposerSection(section: 'attachments' | 'templates'): void {
    const details = (this.host.nativeElement as HTMLElement).querySelector(`details[data-composer-section="${section}"]`) as HTMLDetailsElement | null;
    if (!details) return;
    details.open = true;
    window.requestAnimationFrame(() => details.querySelector('summary')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  protected async sendQuickReplyFlow(event: Event, reply: QuickReply, model: AgentConversationDetail): Promise<void> {
    event.preventDefault();
    const data = reply.interactiveData;
    if (reply.type !== 'FLOW' || !data?.flowId || !data.cta) { this.quickReplyFlowError.set('La respuesta rápida no tiene un Flow válido.'); return; }
    this.sendingQuickReplyFlow.set(true);
    this.quickReplyFlowError.set('');
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/messages/whatsapp-flow`, {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId: data.flowId, body: reply.body, cta: data.cta, footer: data.footer || '' })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo enviar el WhatsApp Flow.');
      this.selectedQuickReply.set(null);
      this.operationNotice.set('Respuesta rápida con Flow enviada.');
      await this.load(false);
    } catch (reason) { this.quickReplyFlowError.set(reason instanceof Error ? reason.message : 'No se pudo enviar el WhatsApp Flow.'); }
    finally { this.sendingQuickReplyFlow.set(false); }
  }
  protected async toggleWhatsAppFlows(model: AgentConversationDetail): Promise<void> {
    if (this.flowComposerOpen()) { this.flowComposerOpen.set(false); return; }
    this.flowComposerOpen.set(true);
    this.flowNotice.set('');
    this.flowListLoading.set(true);
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/whatsapp-flows`, {
        credentials: 'same-origin', headers: { Accept: 'application/json' },
      });
      const result = await response.json() as { flows?: WhatsAppFlowOption[]; error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudieron consultar los WhatsApp Flows.');
      this.whatsappFlows.set(result.flows || []);
    } catch (reason) {
      this.flowNotice.set(reason instanceof Error ? reason.message : 'No se pudieron consultar los WhatsApp Flows.');
    } finally {
      this.flowListLoading.set(false);
    }
  }
  protected selectWhatsAppFlow(event: Event): void {
    this.selectedWhatsAppFlowId.set((event.target as HTMLSelectElement).value);
  }
  protected async sendWhatsAppFlow(event: Event, model: AgentConversationDetail): Promise<void> {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const formData = new FormData(form);
    this.sendingWhatsAppFlow.set(true);
    this.flowNotice.set('');
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/messages/whatsapp-flow`, {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: this.selectedWhatsAppFlowId(),
          body: formData.get('body'),
          cta: formData.get('cta'),
          footer: formData.get('footer'),
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo enviar el WhatsApp Flow.');
      this.flowComposerOpen.set(false);
      this.selectedWhatsAppFlowId.set('');
      this.operationNotice.set('WhatsApp Flow enviado.');
      await this.load(false);
    } catch (reason) {
      this.flowNotice.set(reason instanceof Error ? reason.message : 'No se pudo enviar el WhatsApp Flow.');
    } finally {
      this.sendingWhatsAppFlow.set(false);
    }
  }
  protected setDraft(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement).value);
    this.signalTyping();
  }
  protected insertEmoji(emoji: string): void {
    const textarea = this.messageInput?.nativeElement;
    const current = textarea?.value ?? this.draft();
    const start = textarea?.selectionStart ?? current.length;
    const end = textarea?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${emoji}${current.slice(end)}`;
    this.draft.set(next);
    this.emojiTrayOpen.set(false);
    this.signalTyping();
    window.requestAnimationFrame(() => {
      const input = this.messageInput?.nativeElement;
      if (!input) return;
      const cursor = start + emoji.length;
      input.focus();
      input.setSelectionRange(cursor, cursor);
    });
  }
  protected selectSticker(event: Event): void {
    this.stickerFile.set((event.target as HTMLInputElement).files?.[0] || null);
    this.stickerError.set('');
  }
  protected stickerSize(file: File): string { return `${Math.ceil(file.size / 1024)} KB`; }
  protected async sendSticker(event: Event, model: AgentConversationDetail): Promise<void> {
    event.preventDefault();
    const file = this.stickerFile();
    if (!file) return;
    await this.uploadStickerFile(file, model);
  }
  protected async sendRecentSticker(model: AgentConversationDetail): Promise<void> {
    const sticker = this.selectedRecentSticker();
    if (!sticker || this.sendingSticker()) return;
    this.sendingSticker.set(true);
    this.stickerError.set('');
    try {
      const response = await fetch(this.mediaFileUrl(sticker), { credentials: 'same-origin' });
      if (!response.ok) throw new Error('No se pudo cargar el sticker reciente. Elige el archivo original para enviarlo.');
      const blob = await response.blob();
      const file = new File([blob], `sticker-${sticker.id}.webp`, { type: 'image/webp' });
      await this.uploadStickerFile(file, model, true);
    } catch (reason) {
      this.stickerError.set(reason instanceof Error ? reason.message : 'No se pudo preparar el sticker reciente.');
      this.sendingSticker.set(false);
    }
  }
  private async uploadStickerFile(file: File, model: AgentConversationDetail, alreadySending = false): Promise<void> {
    if (file.size > 100 * 1024) {
      this.stickerError.set('El sticker estático debe pesar 100 KB o menos.');
      if (alreadySending) this.sendingSticker.set(false);
      return;
    }
    if (file.type !== 'image/webp' && !file.name.toLowerCase().endsWith('.webp')) {
      this.stickerError.set('Selecciona un sticker WebP estático.');
      if (alreadySending) this.sendingSticker.set(false);
      return;
    }
    if (!alreadySending) this.sendingSticker.set(true);
    this.stickerError.set('');
    const formData = new FormData();
    formData.append('file', file);
    try {
      const response = await fetch(this.mediaUrl(model), { method: 'POST', body: formData, credentials: 'same-origin' });
      const finalUrl = new URL(response.url, window.location.origin);
      if (!response.ok || finalUrl.searchParams.get('error') === 'media') {
        throw new Error(finalUrl.searchParams.get('detail') || 'No se pudo enviar el sticker.');
      }
      this.stickerFile.set(null);
      this.selectedStickerId.set('');
      const input = this.stickerInput?.nativeElement;
      if (input) input.value = '';
      this.operationNotice.set('Sticker enviado.');
      await this.load(false);
    } catch (reason) {
      this.stickerError.set(reason instanceof Error ? reason.message : 'No se pudo enviar el sticker. Revisa tu conexión.');
    } finally {
      this.sendingSticker.set(false);
    }
  }
  protected async react(model: AgentConversationDetail, message: ConversationMessage, emoji: string): Promise<void> {
    if (!message.wamid) return;
    this.openMessageMenuId.set('');
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/reactions`, {
        method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: message.wamid, emoji }),
      });
      if (!response.ok) throw new Error('No se pudo enviar la reacción.');
      this.operationNotice.set(emoji ? `Reacción ${emoji} enviada.` : 'Reacción retirada.');
    } catch (reason) {
      this.operationNotice.set(reason instanceof Error ? reason.message : 'No se pudo enviar la reacción.');
    }
  }
  protected toggleMessageMenu(messageId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.openMessageMenuId.update((current) => current === messageId ? '' : messageId);
  }
  protected canReply(model: AgentConversationDetail, message: ConversationMessage): boolean {
    return Boolean(message.direction === 'IN' && message.wamid && !message.deletedAt && !message.isInternalNote && model.conversation.status === 'OPEN' && model.hasOpenWindow && !model.conversation.contact.optOutAt);
  }
  protected replyTo(model: AgentConversationDetail, message: ConversationMessage): void {
    if (!this.canReply(model, message)) return;
    this.replyTarget.set({ id: message.id, author: message.direction === 'IN' ? 'Cliente' : 'Equipo', excerpt: (message.body || `[${this.mediaLabel(message.type)}]`).slice(0, 180) });
    this.openMessageMenuId.set('');
    window.requestAnimationFrame(() => this.messageInput?.nativeElement.focus());
  }
  protected replyTargetMessage(model: AgentConversationDetail, message: ConversationMessage): ConversationMessage | undefined {
    return model.conversation.messages.find((candidate) => candidate.id === message.replyToMessageId);
  }
  protected async copyMessage(message: ConversationMessage): Promise<void> {
    this.openMessageMenuId.set('');
    const text = message.body?.trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('No se pudo copiar el mensaje.');
      }
      this.operationNotice.set('Mensaje copiado.');
    } catch {
      this.operationNotice.set('No se pudo copiar el mensaje.');
    }
  }
  protected async setContactBlocked(model: AgentConversationDetail, blocked: boolean): Promise<void> {
    const action = blocked ? 'bloquear' : 'desbloquear';
    if (blocked && !await this.confirmDialog.confirm({title:'Bloquear contacto',message:`¿Bloquear a ${this.contactName(model)} en WhatsApp? Ya no podrá enviar mensajes a este número.`,danger:true})) return;
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/block`, {
        method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocked }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `No se pudo ${action} al contacto.`);
      await this.load(false);
      this.operationNotice.set(blocked ? 'Contacto bloqueado en WhatsApp.' : 'Contacto desbloqueado en WhatsApp.');
    } catch (reason) {
      this.operationNotice.set(reason instanceof Error ? reason.message : `No se pudo ${action} al contacto.`);
    }
  }
  protected async removeRemoteMedia(message: ConversationMessage): Promise<void> {
    if (!message.mediaId || !await this.confirmDialog.confirm({title:'Eliminar archivo',message:'Se eliminará el archivo de Meta y su copia guardada en Margarita. Esta acción no se puede deshacer.',danger:true})) return;
    try {
      const response = await fetch(`/admin/whatsapp/media/${encodeURIComponent(message.mediaId)}`, { method: 'DELETE', credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo eliminar el archivo.');
      this.operationNotice.set('Archivo eliminado de Meta y de la copia local.');
      await this.load(false);
    } catch (reason) {
      this.operationNotice.set(reason instanceof Error ? reason.message : 'No se pudo eliminar el archivo.');
    }
  }
  protected onThreadScroll(event: Event): void {
    const element = event.target as HTMLDivElement;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    this.shouldStickToBottom = atBottom;
    this.showJumpToLatest.set(!atBottom && element.scrollHeight > element.clientHeight + 80);
  }
  protected jumpToLatest(): void {
    const thread = this.thread?.nativeElement;
    if (!thread) return;
    thread.scrollTo({ top: thread.scrollHeight, behavior: 'smooth' });
  }
  protected formatRecordingTime(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
  protected callStatus(status: string): string { return ({ RINGING: 'sonando', CONNECTING: 'conectando', ACTIVE: 'activa', COMPLETED: 'finalizada', MISSED: 'perdida', REJECTED: 'rechazada', FAILED: 'no completada' } as Record<string, string>)[status] || status; }

  protected async startVoiceRecording(): Promise<void> {
    this.voiceError.set('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.voiceError.set('Este navegador no permite grabar audio. Puedes adjuntar una grabación desde tu dispositivo.');
      return;
    }
    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const supportedTypes = [
        'audio/mp4;codecs="mp4a.40.2"',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/webm;codecs=opus'
      ];
      const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported(type));
      this.mediaRecorder = new MediaRecorder(this.mediaStream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64000
      });
      this.recordedChunks = [];
      this.discardOnStop = false;
      this.recordingStartedAt = Date.now();
      this.recordingSeconds.set(0);
      this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) this.recordedChunks.push(event.data);
      };
      this.mediaRecorder.onerror = () => {
        this.voiceError.set('No se pudo grabar el audio. Revisa el permiso del micrófono e inténtalo de nuevo.');
        this.mediaStream?.getTracks().forEach((track) => track.stop());
        this.mediaStream = null;
        this.recording.set(false);
      };
      this.mediaRecorder.onstop = () => this.finishVoiceRecording();
      this.mediaRecorder.start(250);
      this.recording.set(true);
      this.recordingTimer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.recordingStartedAt) / 1000);
        this.recordingSeconds.set(elapsed);
        if (elapsed >= 180) this.stopVoiceRecording();
      }, 1000);
    } catch (reason: unknown) {
      this.mediaStream?.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
      const name = reason instanceof DOMException ? reason.name : '';
      this.voiceError.set(name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Permite el acceso al micrófono en el navegador para grabar una nota de voz.'
        : 'No se pudo iniciar el micrófono. Revisa sus permisos e inténtalo de nuevo.');
    }
  }

  protected stopVoiceRecording(): void {
    if (this.mediaRecorder?.state === 'recording') this.mediaRecorder.stop();
  }

  protected discardVoiceRecording(): void {
    if (this.mediaRecorder?.state === 'recording') {
      this.discardOnStop = true;
      this.mediaRecorder.stop();
    }
    this.clearVoicePreview();
    this.voiceError.set('');
  }

  protected async sendVoiceNote(model: AgentConversationDetail): Promise<void> {
    const blob = this.recordedVoice;
    if (!blob?.size) {
      this.voiceError.set('No hay una grabación lista para enviar.');
      return;
    }
    const mimeType = blob.type.split(';')[0].toLowerCase();
    const extension = mimeType === 'audio/mp4' ? 'm4a' : mimeType === 'audio/ogg' ? 'ogg' : 'webm';
    const formData = new FormData();
    formData.append('file', new File([blob], `nota-de-voz.${extension}`, { type: blob.type || 'audio/webm' }));
    formData.append('voiceNote', 'true');
    this.sendingVoice.set(true);
    this.voiceError.set('');
    try {
      const response = await fetch(this.mediaUrl(model), { method: 'POST', body: formData, credentials: 'same-origin' });
      const finalUrl = new URL(response.url, window.location.origin);
      const error = finalUrl.searchParams.get('error');
      if (!response.ok || error === 'media') {
        this.voiceError.set(finalUrl.searchParams.get('detail') || 'No se pudo enviar el audio.');
        return;
      }
      this.clearVoicePreview();
      await this.load(false);
    } catch {
      this.voiceError.set('No se pudo completar el envío. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      this.sendingVoice.set(false);
    }
  }

  private finishVoiceRecording(): void {
    this.recording.set(false);
    if (this.recordingTimer !== null) window.clearInterval(this.recordingTimer);
    this.recordingTimer = null;
    this.mediaStream?.getTracks().forEach((track) => track.stop());
    this.mediaStream = null;
    if (this.discardOnStop) {
      this.discardOnStop = false;
      this.recordedChunks = [];
      return;
    }
    const type = this.mediaRecorder?.mimeType || this.recordedChunks[0]?.type || 'audio/webm';
    const blob = new Blob(this.recordedChunks, { type });
    if (!blob.size) {
      this.voiceError.set('La grabación quedó vacía. Inténtalo de nuevo.');
      return;
    }
    this.clearVoicePreview();
    this.recordedVoice = blob;
    this.voicePreviewUrl.set(URL.createObjectURL(blob));
  }

  private clearVoicePreview(): void {
    if (this.voicePreviewUrl()) URL.revokeObjectURL(this.voicePreviewUrl());
    this.voicePreviewUrl.set('');
    this.recordedChunks = [];
    this.recordedVoice = null;
  }
  protected listUrl(): string { return this.isAdmin ? '/panel/admin/conversations' : '/panel/agent/conversations'; }
  protected exportUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${encodeURIComponent(model.conversation.id)}/export`; }
  protected toggleConversationExpanded(): void {
    const expanded = !this.conversationExpanded();
    this.conversationExpanded.set(expanded);
    document.body.classList.toggle('conversation-expanded-open', expanded);
    if (expanded) requestAnimationFrame(() => this.thread?.nativeElement.focus({ preventScroll: true }));
  }
  protected messageUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/free-text`; }
  protected localMessageUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/local`; }
  protected deleteUrl(model: AgentConversationDetail, message: ConversationMessage): string { return `${this.routeBase()}/${model.conversation.id}/messages/${message.id}/delete`; }
  protected restoreUrl(model: AgentConversationDetail, message: ConversationMessage): string { return `/admin/conversations/${model.conversation.id}/messages/${message.id}/restore`; }
  protected mediaUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/media`; }
  protected mediaFileUrl(message: ConversationMessage): string { return `/media/${encodeURIComponent(message.id)}`; }
  protected mediaMessages(): ConversationMessage[] {
    return (this.data()?.conversation.messages || []).filter((message) => Boolean(message.mediaId) && !message.deletedAt && ['CLEAN', 'NOT_REQUIRED'].includes(message.mediaScanStatus || ''));
  }
  protected async analyzeAndOpen(message: ConversationMessage): Promise<void> {
    try {
      const response = await fetch(`${this.mediaFileUrl(message)}?scan=1`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (response.ok) {
        this.updateMediaScanStatus(message.id, 'CLEAN');
        this.openMediaPreview(message);
        return;
      }
      if (response.status === 423) {
        this.updateMediaScanStatus(message.id, 'BLOCKED');
        return;
      }
      this.updateMediaScanStatus(message.id, 'ERROR');
    } catch {
      this.updateMediaScanStatus(message.id, 'ERROR');
    }
  }
  protected setMediaScanStatus(message: ConversationMessage, status: NonNullable<ConversationMessage['mediaScanStatus']>): void {
    this.updateMediaScanStatus(message.id, status);
  }
  protected async refreshMediaScanStatus(message: ConversationMessage): Promise<void> {
    try {
      const response = await fetch(`${this.mediaFileUrl(message)}?scan=1`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      this.updateMediaScanStatus(message.id, response.ok ? 'CLEAN' : response.status === 423 ? 'BLOCKED' : 'ERROR');
    } catch {
      this.updateMediaScanStatus(message.id, 'ERROR');
    }
  }
  private updateMediaScanStatus(messageId: string, status: NonNullable<ConversationMessage['mediaScanStatus']>): void {
    this.data.update((detail) => detail ? {
      ...detail,
      conversation: {
        ...detail.conversation,
        messages: detail.conversation.messages.map((message) => message.id === messageId ? { ...message, mediaScanStatus: status } : message)
      }
    } : detail);
  }
  protected previewImages(): ConversationMessage[] {
    return this.mediaMessages().filter((message) => message.type === 'IMAGE' || message.type === 'STICKER');
  }
  protected openMediaPreview(message: ConversationMessage): void {
    if (!this.mediaPreview()) {
      this.mediaPreviewOpener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    }
    const images = this.previewImages();
    const index = images.findIndex(({ id }) => id === message.id);
    this.resetZoom();
    this.mediaPreviewIndex.set(index >= 0 ? index : 0);
    this.mediaPreview.set({ url: this.mediaFileUrl(message), label: message.body || this.mediaLabel(message.type), type: message.type, id: message.id });
    requestAnimationFrame(() => {
      const dialog = this.mediaDialog?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
    });
  }
  protected mediaPreviewPosition(): string {
    const preview = this.mediaPreview();
    if (!preview) return '';
    if (preview.type !== 'IMAGE' && preview.type !== 'STICKER') return this.mediaLabel(preview.type);
    return `${this.mediaPreviewIndex() + 1} de ${this.previewImages().length}`;
  }
  protected previousMedia(): void {
    const images = this.previewImages();
    if (images.length < 2) return;
    const next = (this.mediaPreviewIndex() - 1 + images.length) % images.length;
    this.openMediaPreview(images[next]);
  }
  protected nextMedia(): void {
    const images = this.previewImages();
    if (images.length < 2) return;
    const next = (this.mediaPreviewIndex() + 1) % images.length;
    this.openMediaPreview(images[next]);
  }
  protected closeMediaPreview(): void {
    const dialog = this.mediaDialog?.nativeElement;
    if (dialog?.open) {
      dialog.close();
      return;
    }
    this.finishMediaPreviewClose();
  }
  protected onMediaDialogClose(): void {
    this.finishMediaPreviewClose();
  }
  protected onMediaDialogClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closeMediaPreview();
  }
  private finishMediaPreviewClose(): void {
    this.mediaPreview.set(null);
    this.mediaPreviewIndex.set(0);
    this.resetZoom();
    this.mediaPointers.clear();
    this.mediaDragging.set(false);
    const opener = this.mediaPreviewOpener;
    this.mediaPreviewOpener = null;
    requestAnimationFrame(() => opener?.isConnected && opener.focus());
  }
  protected zoomPercent(): number { return Math.round(this.mediaZoom() * 100); }
  protected zoomIn(): void { this.setMediaZoom(this.mediaZoom() * 1.25); }
  protected zoomOut(): void { this.setMediaZoom(this.mediaZoom() / 1.25); }
  protected resetZoom(): void { this.mediaZoom.set(1); this.mediaX.set(0); this.mediaY.set(0); this.mediaMoved = false; }
  private setMediaZoom(value: number): void {
    const zoom = Math.min(4, Math.max(1, value));
    this.mediaZoom.set(zoom);
    if (zoom === 1) { this.mediaX.set(0); this.mediaY.set(0); }
  }
  protected onLightboxClick(): void {
    if (this.mediaMoved) { this.mediaMoved = false; return; }
    this.closeMediaPreview();
  }
  protected onMediaWheel(event: WheelEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (event.deltaY < 0) this.zoomIn(); else this.zoomOut();
  }
  protected onMediaDoubleClick(): void {
    if (this.mediaZoom() > 1) this.resetZoom(); else { this.mediaZoom.set(2); this.mediaX.set(0); this.mediaY.set(0); }
  }
  protected onMediaPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    this.mediaPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.mediaMoved = false;
    if (this.mediaPointers.size === 1) {
      this.mediaStart = { x: event.clientX, y: event.clientY, offsetX: this.mediaX(), offsetY: this.mediaY() };
      this.mediaDragging.set(this.mediaZoom() > 1);
    } else if (this.mediaPointers.size === 2) {
      this.pinchStartDistance = this.pointerDistance();
      this.pinchStartZoom = this.mediaZoom();
      this.mediaDragging.set(true);
    }
  }
  protected onMediaPointerMove(event: PointerEvent): void {
    if (!this.mediaPointers.has(event.pointerId)) return;
    this.mediaPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.mediaPointers.size === 2) {
      const distance = this.pointerDistance();
      if (this.pinchStartDistance > 0) this.setMediaZoom(this.pinchStartZoom * (distance / this.pinchStartDistance));
      this.mediaMoved = true;
      return;
    }
    if (this.mediaZoom() <= 1 || window.matchMedia('(max-width: 850px)').matches) return;
    const dx = event.clientX - this.mediaStart.x;
    const dy = event.clientY - this.mediaStart.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) this.mediaMoved = true;
    this.mediaX.set(this.mediaStart.offsetX + dx);
    this.mediaY.set(this.mediaStart.offsetY + dy);
  }
  protected onMediaPointerUp(event: PointerEvent): void {
    const tracked = this.mediaPointers.has(event.pointerId);
    if (tracked && this.mediaPointers.size === 1 && this.mediaZoom() === 1 && !this.mediaMoved) {
      const dx = event.clientX - this.mediaStart.x;
      const dy = event.clientY - this.mediaStart.y;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx > 0) this.previousMedia();
        else this.nextMedia();
      }
    }
    this.mediaPointers.delete(event.pointerId);
    if (this.mediaPointers.size === 0) this.mediaDragging.set(false);
  }
  private pointerDistance(): number {
    const points = [...this.mediaPointers.values()];
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  }
  @HostListener('document:keydown', ['$event'])
  protected onKeyboardShortcut(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.openMessageMenuId()) {
        event.preventDefault();
        this.openMessageMenuId.set('');
      } else if (this.replyTarget()) {
        event.preventDefault();
        this.replyTarget.set(null);
      } else if (this.mediaPreview()) {
        event.preventDefault();
        this.closeMediaPreview();
      } else if (this.conversationExpanded()) {
        this.toggleConversationExpanded();
      }
      return;
    }
    const preview = this.mediaPreview();
    if (!preview || (preview.type !== 'IMAGE' && preview.type !== 'STICKER') || event.altKey || event.ctrlKey || event.metaKey || (event.shiftKey && !['+'].includes(event.key))) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); this.previousMedia(); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); this.nextMedia(); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); this.zoomIn(); }
    else if (event.key === '-') { event.preventDefault(); this.zoomOut(); }
    else if (event.key === '0') { event.preventDefault(); this.resetZoom(); }
  }
  @HostListener('document:click', ['$event'])
  protected closeMessageMenuOnOutsideClick(event: MouseEvent): void {
    if (this.openMessageMenuId() && event.target instanceof HTMLElement && !event.target.closest('.message-actions')) {
      this.openMessageMenuId.set('');
    }
  }
  protected templateUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/template`; }
  protected selectTemplate(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const form = select.form;
    this.selectedTemplateId.set(select.value);
    form?.querySelectorAll<HTMLInputElement>('input[name^="variable"], input[name="headerVariable"], input[name="buttonVariable"]').forEach((input) => { input.value = ''; });
  }
  protected templateShape(template: AdvancedConversationData['templates'][number]): TemplateVariableShape { return getTemplateVariableShape(template.components); }
  protected templateBodyIndexes(template: AdvancedConversationData['templates'][number]): number[] { return Array.from({ length: Math.min(this.templateShape(template).body, 3) }, (_value, index) => index + 1); }
  protected interactiveUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/interactive`; }
  protected interactiveListUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/messages/interactive-list`; }
  protected assignUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/assign`; }
  protected leadUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/lead`; }
  protected guidedFlowEndUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/guided-flow/end`; }
  protected keywordRulesResetUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/keyword-rules/reset`; }
  protected guidedFlowApproveUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/guided-flow/approve`; }
  protected aiPauseUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/ai-pause`; }
  protected aiResumeUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/ai-resume`; }
  protected aiUseUrl(model: AgentConversationDetail, suggestionId: string): string { return `${this.routeBase()}/${model.conversation.id}/ai/${suggestionId}/use`; }
  protected aiSendFlowUrl(model: AgentConversationDetail, suggestionId: string): string { return `${this.routeBase()}/${model.conversation.id}/ai/${suggestionId}/send-flow`; }
  protected confirmAiFlowSend(event: Event): void { if (!window.confirm('¿Enviar la respuesta y el botón que abre el Flow al cliente?')) event.preventDefault(); }
  protected advancedSuccessText(value: string): string { return value === 'ai_flow_sent' ? 'Respuesta y WhatsApp Flow enviados.' : value === 'keyword_rules_reset' ? 'Prueba reiniciada. El siguiente mensaje entrante podrá activar una regla coincidente.' : value === 'keyword_rules_none' ? 'No se encontró esta conversación para reiniciar sus reglas.' : value; }
  protected advancedErrorText(value: string): string { return value === 'ai_flow_length' ? 'La respuesta de IA es demasiado larga para incluirse en el mensaje del Flow. Usa el borrador como texto.' : value === 'ai_flow' ? 'No se pudo enviar el Flow. Revisa que siga publicado en la WABA del número y que la ventana de atención esté abierta.' : value === 'keyword_rules_reset' ? 'No se pudo reiniciar la prueba de reglas de esta conversación.' : `No se pudo completar la acción (${value}).`; }
  protected aiDiscardUrl(model: AgentConversationDetail, suggestionId: string): string { return `${this.routeBase()}/${model.conversation.id}/ai/${suggestionId}/discard`; }
  protected closeUrl(model: AgentConversationDetail): string { return `${this.routeBase()}/${model.conversation.id}/close`; }
  protected reopenUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/reopen`; }
  protected purgeUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/purge`; }
  protected archiveUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/archive`; }
  protected unarchiveUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/unarchive`; }
  protected clearMediaUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/media/clear`; }
  protected deleteConversationUrl(model: AgentConversationDetail): string { return `/admin/conversations/${model.conversation.id}/delete`; }
  protected isPlaceholder(body: string): boolean { return body.startsWith('[') && body.endsWith(']'); }
  protected mediaLabel(type: string): string { return ({ IMAGE: 'Imagen', STICKER: 'Sticker', VIDEO: 'Video', AUDIO: 'Audio', DOCUMENT: 'Documento', CONTACT: 'Contacto' } as Record<string, string>)[type] || 'Archivo'; }
  protected tick(status: string): string { return ({ CREATED: '🕓', SENDING: '🕓', SENT: '✓', DELIVERED: '✓✓', READ: '✓✓', FAILED: '⚠' } as Record<string, string>)[status] || '🕓'; }

  protected dateLabel(value: string, timezone: string): string {
    const date = new Date(value);
    return `${date.toLocaleDateString('es-MX', { timeZone: timezone, day: 'numeric', month: 'short' })} · ${date.toLocaleTimeString('es-MX', { timeZone: timezone, hour: '2-digit', minute: '2-digit' })}`;
  }

  protected toggleDeleted(event: Event): void {
    this.showDeleted.set((event.target as HTMLInputElement).checked);
    const query = this.showDeleted() ? '?deleted=1' : '';
    window.history.replaceState({}, '', `${window.location.pathname}${query}`);
    void this.load(false);
  }
  protected retryLoad(): void { void this.load(); }

  protected async confirmPurge(event: Event): Promise<void> {
    await this.submitAfterConfirmation(event,'Eliminar mensajes','Se eliminarán definitivamente todos los mensajes de esta conversación.');
  }
  protected async confirmClearMedia(event: Event): Promise<void> {
    await this.submitAfterConfirmation(event,'Borrar archivos','Se borrarán los archivos de esta conversación; los mensajes se conservan.');
  }
  protected async confirmDeleteConversation(event: Event): Promise<void> {
    await this.submitAfterConfirmation(event,'Eliminar conversación','Se eliminará la conversación y todos sus mensajes. Esta acción no se puede deshacer.');
  }
  protected async confirmResetKeywordRules(event: Event): Promise<void> {
    await this.submitAfterConfirmation(event, 'Reiniciar prueba de reglas', 'El siguiente mensaje entrante de este chat volverá a ser elegible para las reglas activas por palabra o frase del número actual. Si coincide, se enviará su respuesta y Flow. Se borrará también cualquier avance temporal de flujo guiado. Se conservan los mensajes y leads, y no se modifica la bienvenida.', { confirmText: 'Reiniciar prueba', danger: false });
  }

  private async submitAfterConfirmation(event:Event,title:string,message:string,options:{confirmText?:string;danger?:boolean}={ }):Promise<void>{event.preventDefault();const form=event.currentTarget as HTMLFormElement|null;if(!form||!await this.confirmDialog.confirm({title,message,...options}))return;HTMLFormElement.prototype.submit.call(form);}

  private async load(showLoading = true): Promise<void> {
    if (showLoading) this.loading.set(true);
    let scrollToLatest = false;
    try {
      const query = new URLSearchParams();
      if (this.isAdmin && this.showDeleted()) query.set('deleted', '1');
      const pageQuery = new URLSearchParams(window.location.search);
      for (const key of ['success', 'error']) {
        const value = pageQuery.get(key);
        if (value) query.set(key, value);
      }
      const detailQuery = query.size ? `?${query.toString()}` : '';
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(this.id)}/data${detailQuery}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (response.status === 404) throw new Error('La conversación no existe o no tienes acceso.');
      if (!response.ok) throw new Error('No se pudo cargar la conversación.');
      if (!(response.headers.get('content-type') || '').includes('application/json')) throw new Error('La sesión venció. Inicia sesión para continuar.');
      const result = await response.json() as AgentConversationDetail;
      scrollToLatest = !this.hasInitialScroll || this.shouldStickToBottom;
      this.data.set(result);
      this.hasInitialScroll = true;
      void this.loadAdvanced(detailQuery);
      if (this.callHistoryDetails?.nativeElement.open) this.refreshCallHistory();
      this.error.set('');
    } catch (reason: unknown) {
      this.error.set(reason instanceof Error ? reason.message : 'Ocurrió un error inesperado.');
    } finally {
      this.loading.set(false);
      if (scrollToLatest) this.scheduleScrollToLatest();
    }
  }

  protected loadCallHistory(event: Event): void {
    if (!(event.currentTarget as HTMLDetailsElement).open || this.callHistoryRequest) return;
    this.refreshCallHistory();
  }

  private refreshCallHistory(): void {
    if (this.callHistoryRequest) return;
    this.callHistoryLoading.set(true);
    this.callHistoryError.set('');
    this.callHistoryRequest = fetch(`/panel/calls/conversations/${encodeURIComponent(this.id)}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) throw new Error('No se pudo cargar el historial de llamadas.');
        const result = await response.json() as { calls?: CallHistoryItem[] };
        this.callHistory.set(result.calls || []);
      })
      .catch((reason: unknown) => this.callHistoryError.set(reason instanceof Error ? reason.message : 'No se pudo cargar el historial de llamadas.'))
      .finally(() => {
        this.callHistoryLoading.set(false);
        this.callHistoryRequest = null;
      });
  }

  private async loadAdvanced(deletedQuery: string): Promise<void> {
    try {
      const response = await fetch(`${this.routeBase()}/${encodeURIComponent(this.id)}/legacy${deletedQuery}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) this.advanced.set(await response.json() as AdvancedConversationData);
    } catch { /* Los datos auxiliares no bloquean la conversación ni las llamadas. */ }
  }

  private scheduleScrollToLatest(): void {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const thread = this.thread?.nativeElement;
      if (!thread) return;
      thread.scrollTop = thread.scrollHeight;
      this.shouldStickToBottom = true;
      this.showJumpToLatest.set(false);
    }));
  }

  private routeBase(): string { return this.isAdmin ? '/admin/conversations' : '/agent/conversations'; }
  private signalTyping(): void {
    if (!this.draft().trim() || this.typingTimer !== null || Date.now() - this.lastTypingAt < 8000) return;
    this.typingTimer = window.setTimeout(() => {
      this.typingTimer = null;
      this.lastTypingAt = Date.now();
      void fetch(`${this.routeBase()}/${encodeURIComponent(this.id)}/typing`, {
        method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}',
      }).then(async (response) => {
        if (!response.ok) {
          const result = await response.json().catch(() => ({})) as { error?: string };
          this.operationNotice.set(`No se pudo mostrar «escribiendo…»${result.error ? ` (${result.error})` : ''}.`);
        }
      }).catch(() => this.operationNotice.set('No se pudo conectar para mostrar «escribiendo…».'));
    }, 350);
  }
}
