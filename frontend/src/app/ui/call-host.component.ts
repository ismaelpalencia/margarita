import { Component, HostListener, inject } from '@angular/core';
import { CallFeatureService } from './call-feature.service';
import { IconComponent } from './icon.component';

@Component({
  selector: 'ui-call-host',
  standalone: true,
  imports: [IconComponent],
  template: `
    @if (feature.incoming(); as incoming) {
      <div class="call-backdrop" role="presentation">
        <section class="call-card incoming-call" role="dialog" aria-modal="true" aria-labelledby="incoming-call-title" aria-describedby="incoming-call-phone">
          <div class="call-card-top"><span class="call-kicker"><i></i>Llamada entrante</span><button type="button" class="call-tone" [attr.aria-pressed]="feature.isToneMuted()" (click)="feature.toggleToneMute()" [attr.aria-label]="feature.isToneMuted() ? 'Activar tono' : 'Silenciar tono'"><ui-icon name="audio"/></button></div>
          <div class="call-avatar"><ui-icon name="phone"/></div>
          <h2 id="incoming-call-title">{{ incoming.contactName || 'Contacto de WhatsApp' }}</h2>
          <p id="incoming-call-phone" class="call-phone">{{ incoming.phone || 'Número no disponible' }}</p>
          @if (incoming.numberName) { <p class="call-line">Línea: {{ incoming.numberName }}</p> }
          @if (feature.status() === 'connecting') { <p class="call-note" role="status">Conectando el audio…</p> }
          <div class="call-actions incoming-actions">
            <button type="button" class="call-reject" [disabled]="feature.status() === 'connecting'" (click)="feature.rejectIncoming()"><ui-icon name="close"/><span>Rechazar</span></button>
            <button type="button" class="call-accept" [disabled]="feature.status() === 'connecting'" (click)="feature.acceptIncoming()"><ui-icon name="phone"/><span>{{ feature.status() === 'connecting' ? 'Conectando…' : 'Contestar' }}</span></button>
          </div>
          <a class="call-open-conversation" [href]="conversationUrl(incoming.conversationId)"><ui-icon name="chat"/><span>Ver conversación</span></a>
        </section>
      </div>
    }
    @if (feature.active(); as call) {
      @if (feature.callMinimized()) {
        <aside class="call-dock" role="status" aria-live="polite">
          <span class="call-dock-indicator" [class.connecting]="feature.status() !== 'active'"></span>
          <div class="call-dock-copy"><strong>{{ call.contactName || call.phone || 'Llamada de WhatsApp' }}</strong><small>{{ feature.status() === 'active' ? formatTime(feature.elapsedSeconds()) : 'Conectando audio…' }}@if (call.numberName) { · {{ call.numberName }} }</small></div>
          <div class="call-dock-actions">
            <a [href]="conversationUrl(call.conversationId)" aria-label="Abrir conversación" title="Abrir conversación"><ui-icon name="chat"/></a>
            <button type="button" (click)="feature.restoreCall()" aria-label="Expandir llamada" title="Expandir llamada"><ui-icon name="chevron"/></button>
            <button type="button" [class.is-muted]="feature.muted()" (click)="feature.toggleMute()" [attr.aria-label]="feature.muted() ? 'Activar micrófono' : 'Silenciar micrófono'" [title]="feature.muted() ? 'Activar micrófono' : 'Silenciar micrófono'"><ui-icon name="audio"/></button>
            <button type="button" class="dock-hangup" (click)="feature.hangup()" [disabled]="feature.hangupRequested()" aria-label="Colgar" title="Colgar"><ui-icon name="phone"/></button>
          </div>
        </aside>
      } @else {
        <div class="call-backdrop" role="presentation">
          <section class="call-card active-call" role="dialog" aria-modal="true" aria-labelledby="active-call-title">
            <div class="call-card-top"><span class="call-kicker"><i class="active-dot"></i>{{ feature.status() === 'active' ? 'Llamada conectada' : 'Llamada de WhatsApp' }}</span><button type="button" class="call-minimize" (click)="feature.minimizeCall()" aria-label="Minimizar llamada" title="Minimizar llamada"><ui-icon name="chevron"/></button></div>
            <div class="call-avatar active-avatar"><ui-icon name="phone"/></div>
            <h2 id="active-call-title">{{ call.contactName || (call.direction === 'INBOUND' ? 'Llamada entrante' : 'Llamando al contacto') }}</h2>
            @if (call.phone) { <p class="call-phone">{{ call.phone }}</p> }
            @if (call.numberName) { <p class="call-line">Línea: {{ call.numberName }}</p> }
            <p class="call-duration" role="timer">{{ feature.status() === 'active' ? formatTime(feature.elapsedSeconds()) : 'Preparando conexión…' }}</p>
            @if (feature.error()) { <p class="call-error" role="alert">{{ feature.error() }}</p> }
            <div class="call-actions active-actions">
              <button type="button" class="call-control" [class.is-muted]="feature.muted()" [disabled]="feature.hangupRequested()" (click)="feature.toggleMute()"><span class="call-control-icon"><ui-icon [name]="feature.muted() ? 'audio' : 'audio'"/></span><span>{{ feature.muted() ? 'Activar micrófono' : 'Silenciar' }}</span></button>
              <button type="button" class="call-hangup" [disabled]="feature.hangupRequested()" (click)="feature.hangup()"><ui-icon name="phone"/><span>{{ feature.hangupRequested() ? 'Colgando…' : 'Colgar' }}</span></button>
            </div>
            <a class="call-open-conversation" [href]="conversationUrl(call.conversationId)"><ui-icon name="chat"/><span>Volver a la conversación</span></a>
            <audio autoplay [srcObject]="feature.remoteStream()"></audio>
          </section>
        </div>
      }
    } @else if (feature.status() === 'error' && feature.error()) {
      <div class="call-backdrop" role="presentation"><section class="call-card call-error-card" role="alertdialog" aria-modal="true" aria-labelledby="call-error-title"><span class="call-kicker">Llamada de WhatsApp</span><h2 id="call-error-title">No se pudo completar</h2><p class="call-error" role="alert">{{ feature.error() }}</p><button type="button" class="call-error-close" (click)="feature.error.set(''); feature.status.set('idle')">Cerrar</button></section></div>
    }
  `,
  styles: [`
    .call-dock-actions button.is-muted{border-color:#d8b764;color:#735b23;background:#fff7dc}.call-presence.disconnected{color:var(--color-warning);border-color:color-mix(in srgb,var(--color-warning) 30%,transparent);background:color-mix(in srgb,var(--color-warning) 9%,var(--ui-surface))}
  `]
})
export class CallHostComponent {
  protected readonly feature = inject(CallFeatureService);
  protected formatTime(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; }
  protected conversationUrl(conversationId: string): string {
    const base = window.location.pathname.startsWith('/panel/agent/') ? '/panel/agent/conversations' : '/panel/admin/conversations';
    return `${base}/${encodeURIComponent(conversationId)}`;
  }

  @HostListener('window:beforeunload', ['$event'])
  protected protectActiveCall(event: BeforeUnloadEvent): void {
    if (!this.feature.active() && !this.feature.incoming() && !this.feature.outgoingSetup()) return;
    event.preventDefault();
    event.returnValue = '';
  }
}
