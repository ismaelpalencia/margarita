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
    :host{display:contents}
    .call-backdrop{position:fixed;z-index:120;inset:0;display:grid;place-items:center;padding:18px max(18px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(18px,env(safe-area-inset-left));background:rgb(12 29 22 / 62%);backdrop-filter:blur(3px);animation:call-fade 160ms ease-out}
    .call-card{width:min(100%,440px);max-height:calc(100dvh - 36px - env(safe-area-inset-top) - env(safe-area-inset-bottom));overflow:auto;padding:clamp(20px,5vw,30px);border:1px solid var(--ui-border,#d9e2dc);border-radius:20px;color:var(--ui-text,#21372d);background:var(--ui-surface,#fffdf8);box-shadow:0 24px 72px rgb(6 21 15 / 34%);text-align:center;animation:call-pop 180ms ease-out}
    .call-card-top{display:flex;align-items:center;justify-content:space-between;min-height:30px;margin-bottom:18px}
    .call-kicker{display:inline-flex;align-items:center;gap:8px;color:var(--ui-muted,#748078);font-size:var(--fs11,11px);font-weight:750;letter-spacing:.08em;text-transform:uppercase}
    .call-kicker i,.call-dock-indicator{width:9px;height:9px;flex:0 0 auto;border-radius:50%;background:var(--color-warning,#c58a36);box-shadow:0 0 0 4px color-mix(in srgb,var(--color-warning,#c58a36) 15%,transparent)}
    .call-kicker i.active-dot,.call-dock-indicator{background:var(--color-success,#28734e);box-shadow:0 0 0 4px color-mix(in srgb,var(--color-success,#28734e) 16%,transparent)}
    .call-dock-indicator.connecting{background:var(--color-warning,#c58a36);box-shadow:0 0 0 4px color-mix(in srgb,var(--color-warning,#c58a36) 16%,transparent);animation:call-pulse 1.1s ease-in-out infinite}
    .call-card h2{margin:12px 0 6px;font-family:Georgia,"Times New Roman",serif;font-size:clamp(var(--fs22,22px),5vw,var(--fs28,28px));line-height:1.15}
    .call-phone,.call-card p{margin:5px 0;color:var(--ui-text-secondary,#64726a);font-size:var(--fs14,14px);overflow-wrap:anywhere}
    .call-line{font-size:var(--fs12,12px)!important;color:var(--ui-muted,#748078)!important}
    .call-avatar{display:grid;width:68px;height:68px;margin:4px auto 14px;place-items:center;border:1px solid color-mix(in srgb,var(--brand-800,#2f7056) 20%,transparent);border-radius:22px;color:var(--brand-800,#2f7056);background:color-mix(in srgb,var(--brand-800,#2f7056) 10%,var(--ui-surface,#fff));}
    .call-avatar ui-icon{width:30px;height:30px}
    .call-avatar.active-avatar{color:var(--color-success,#28734e);background:color-mix(in srgb,var(--color-success,#28734e) 12%,var(--ui-surface,#fff))}
    .call-duration{margin:16px 0 4px!important;color:var(--ui-text,#21372d)!important;font-size:clamp(var(--fs26,26px),8vw,var(--fs34,34px))!important;font-variant-numeric:tabular-nums;font-weight:750;letter-spacing:.04em}
    .call-actions{display:flex;justify-content:center;gap:10px;flex-wrap:wrap;margin-top:22px}
    .call-actions button,.call-card>button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:10px 17px;border:1px solid transparent;border-radius:12px;font:inherit;font-size:var(--fs14,14px);font-weight:700;cursor:pointer;transition:transform 150ms ease-out,box-shadow 150ms ease-out,filter 150ms ease-out}
    .call-actions button:hover:not(:disabled),.call-card>button:hover{transform:translateY(-1px);box-shadow:var(--shadow-soft,0 3px 12px #163c2818)}
    .call-actions button:active:not(:disabled),.call-card>button:active{transform:translateY(1px)}
    .call-actions button:focus-visible,.call-card button:focus-visible,.call-card a:focus-visible{outline:3px solid var(--accent-amber,#c58a36);outline-offset:3px}
    .call-actions button:disabled{opacity:.6;cursor:not-allowed}
    .call-accept,.call-hangup{color:#fff;background:var(--brand-800,#2f7056)}
    .call-reject,.call-hangup{color:#fff;background:var(--color-danger,#a7463d)}
    .call-tone,.call-control,.call-minimize,.call-error-close{color:var(--ui-text,#21372d);border-color:var(--ui-border,#d9e2dc)!important;background:var(--ui-raised,#f3f5f0)}
    .call-tone,.call-minimize{display:grid;width:38px;height:38px;min-height:38px;padding:8px;place-items:center;border:1px solid var(--ui-border,#d9e2dc);border-radius:11px;cursor:pointer}
    .call-tone ui-icon,.call-minimize ui-icon,.call-actions ui-icon,.call-open-conversation ui-icon{width:18px;height:18px}
    .call-control{display:grid;justify-items:center;gap:6px;min-width:100px;min-height:74px!important;border:1px solid var(--ui-border,#d9e2dc)!important;background:var(--ui-raised,#f3f5f0)}
    .call-control.is-muted,.call-dock-actions button.is-muted{border-color:#d8b764!important;color:#735b23;background:#fff7dc}
    .call-control-icon{display:grid;width:35px;height:35px;place-items:center;border-radius:50%;background:var(--ui-surface,#fff)}
    .call-hangup{min-width:112px}
    .call-error{padding:10px 12px!important;border:1px solid color-mix(in srgb,var(--color-danger,#a7463d) 28%,transparent);border-radius:10px;color:var(--color-danger,#a7463d)!important;background:color-mix(in srgb,var(--color-danger,#a7463d) 8%,var(--ui-surface,#fff));font-size:var(--fs13,13px)!important;line-height:1.45}
    .call-note{margin-top:12px!important;font-size:var(--fs13,13px)!important}
    .call-open-conversation{display:inline-flex;align-items:center;justify-content:center;gap:7px;margin-top:18px;color:var(--brand-800,#2f7056);font-size:var(--fs13,13px);font-weight:650;text-decoration:none}
    .call-open-conversation:hover{text-decoration:underline}
    .call-dock{position:fixed;z-index:120;right:max(20px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));display:flex;align-items:center;gap:14px;width:min(460px,calc(100vw - 32px));padding:13px 14px;border:1px solid var(--ui-border,#d9e2dc);border-radius:16px;color:var(--ui-text,#21372d);background:var(--ui-surface,#fffdf8);box-shadow:0 12px 38px rgb(6 21 15 / 22%);animation:call-pop 160ms ease-out}
    .call-dock-copy{display:grid;min-width:0;flex:1;gap:4px}.call-dock-copy strong,.call-dock-copy small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.call-dock-copy strong{font-size:var(--fs14,14px)}.call-dock-copy small{color:var(--ui-muted,#748078);font-size:var(--fs12,12px);font-variant-numeric:tabular-nums}
    .call-dock-actions{display:flex;align-items:center;gap:6px}.call-dock-actions a,.call-dock-actions button{display:grid;width:38px;height:38px;padding:8px;place-items:center;border:1px solid var(--ui-border,#d9e2dc);border-radius:10px;color:var(--ui-text-secondary,#52665a);background:var(--ui-raised,#f3f5f0);cursor:pointer}.call-dock-actions a:hover,.call-dock-actions button:hover:not(:disabled){filter:brightness(.96)}.call-dock-actions a:focus-visible,.call-dock-actions button:focus-visible{outline:3px solid var(--accent-amber,#c58a36);outline-offset:2px}.call-dock-actions ui-icon{width:18px;height:18px}.call-dock-actions .dock-hangup{color:#fff;border-color:var(--color-danger,#a7463d);background:var(--color-danger,#a7463d)}.call-dock-actions button:disabled{opacity:.6;cursor:not-allowed}
    audio{display:none}
    @keyframes call-fade{from{opacity:0}to{opacity:1}}@keyframes call-pop{from{opacity:0;transform:translateY(5px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes call-pulse{50%{opacity:.55;transform:scale(.85)}}
    @media(max-width:540px){.call-backdrop{padding:14px max(14px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left))}.call-card{padding:21px 17px;border-radius:17px}.call-actions{gap:8px;margin-top:18px}.call-actions button{min-height:48px;padding:10px 13px}.call-dock{right:10px;bottom:max(10px,env(safe-area-inset-bottom));width:calc(100vw - 20px);gap:9px;padding:10px;border-radius:14px}.call-dock-actions{gap:4px}.call-dock-actions a,.call-dock-actions button{width:36px;height:36px}.call-dock-copy strong{font-size:var(--fs13,13px)}}
    @media(prefers-reduced-motion:reduce){.call-backdrop,.call-card,.call-dock,.call-dock-indicator{animation:none!important;transition:none!important}}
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
