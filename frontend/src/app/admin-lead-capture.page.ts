import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface CaptureNumber { id: string; displayName: string | null; phoneNumber: string; whatsappAccount: { displayName: string } }
interface CapturePage { id: string; whatsappNumberId: string; slug: string; title: string; description: string; services: string[]; isActive: boolean }
interface CaptureData { numbers: CaptureNumber[]; pages: CapturePage[] }

@Component({
  selector: 'app-admin-lead-capture-page', standalone: true, imports: [RouterLink],
  template: `
    <main class="capture-admin">
      <a class="back" routerLink="/panel/admin/leads">← Volver a Leads</a>
      <header><p class="eyebrow">CAPTURA DE CLIENTES</p><h1>Solicitudes de cita</h1><p class="intro">Comparte un formulario breve desde una regla por palabra. La solicitud llegará como lead a la conversación y el equipo confirmará disponibilidad por WhatsApp.</p></header>
      @if (error()) { <p class="notice error" role="alert">{{ error() }}</p> }
      @if (notice()) { <p class="notice" role="status">{{ notice() }}</p> }
      @if (loading()) { <p>Cargando números…</p> }
      @else {
        <section class="card">
          <div class="card-heading"><div><h2>Configura la página</h2><p>Se crea una página por número; sus servicios y leads quedan separados.</p></div><span class="step-mark">01</span></div>
          <form (submit)="save($event)">
            <label>Número de WhatsApp<select required [value]="numberId()" (change)="onNumberChange($event)"><option value="">Selecciona un número</option>@for (number of data()?.numbers || []; track number.id) { <option [value]="number.id">{{ number.whatsappAccount.displayName }} · {{ number.displayName || number.phoneNumber }}</option> }</select></label>
            <label>Título<input required maxlength="100" [value]="title()" (input)="title.set(value($event))" placeholder="Agenda tu visita"></label>
            <label>Descripción<textarea required maxlength="300" rows="3" [value]="description()" (input)="description.set(value($event))" placeholder="Cuéntanos qué servicio buscas y cuándo te gustaría venir."></textarea></label>
            <label>Servicios u opciones <small>Una opción por línea, hasta 12.</small><textarea required rows="5" [value]="servicesText()" (input)="servicesText.set(value($event))" placeholder="Corte de cabello&#10;Barba&#10;Corte y barba"></textarea></label>
            <label class="toggle"><input type="checkbox" [checked]="enabled()" (change)="enabled.set(checked($event))"><span><b>Publicar página</b><small>El enlace solo funcionará cuando esté activa.</small></span></label>
            <button class="primary" [disabled]="saving() || !(data()?.numbers?.length)">{{ saving() ? 'Guardando…' : 'Guardar página' }}</button>
          </form>
        </section>
        @if (url()) { <section class="share"><div><span class="eyebrow">SIGUIENTE PASO</span><h2>Asocia la página a una regla</h2><p>Ve a IA → Automatizaciones → Palabras de campañas y selecciona esta página. Margarita generará y enviará un enlace temporal distinto para cada conversación; no compartas una URL fija.</p></div></section> }
        <section class="card note"><h2>Qué ocurre al enviarlo</h2><ul><li>La persona indica el servicio y su fecha y horario preferidos.</li><li>La respuesta se guarda como lead asociado a su conversación y número de WhatsApp.</li><li>El equipo recibe una solicitud; tiene que confirmar la cita por WhatsApp.</li><li>El enlace dura siete días y acepta un solo envío.</li></ul></section>
      }
    </main>
  `,
  styleUrl: './admin-lead-capture.page.css'
})
export class AdminLeadCapturePage {
  protected readonly loading = signal(true); protected readonly saving = signal(false); protected readonly error = signal(''); protected readonly notice = signal(''); protected readonly data = signal<CaptureData | null>(null); protected readonly numberId = signal(''); protected readonly title = signal('Solicita tu cita'); protected readonly description = signal('Cuéntanos qué servicio buscas y cuándo te gustaría venir. El equipo confirmará contigo por WhatsApp.'); protected readonly servicesText = signal(''); protected readonly enabled = signal(false); protected readonly url = signal('');
  constructor() { void this.load(); }
  protected value(event: Event): string { return (event.target as HTMLInputElement).value; }
  protected checked(event: Event): boolean { return (event.target as HTMLInputElement).checked; }
  protected onNumberChange(event: Event): void { this.selectNumber(this.value(event)); }
  protected async save(event: Event): Promise<void> {
    event.preventDefault(); this.error.set(''); this.notice.set(''); this.saving.set(true);
    const services = [...new Set(this.servicesText().split('\n').map(value => value.trim()).filter(Boolean))];
    try {
      const response = await fetch('/admin/leads/capture-page', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ whatsappNumberId: this.numberId(), title: this.title(), description: this.description(), services, isActive: this.enabled() }) });
      const result = await response.json() as { page?: CapturePage; url?: string; error?: string };
      if (!response.ok || !result.page) throw new Error(result.error || 'No se pudo guardar la página.');
      this.url.set(result.url || ''); this.notice.set(this.enabled() ? 'Página guardada y publicada.' : 'Página guardada en borrador. Actívala para usarla.');
      this.data.update(data => data ? { ...data, pages: [...data.pages.filter(page => page.whatsappNumberId !== result.page!.whatsappNumberId), result.page!] } : data);
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'No se pudo guardar la página.'); }
    finally { this.saving.set(false); }
  }
  private async load(): Promise<void> {
    try {
      const response = await fetch('/admin/leads/capture-page', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const result = await response.json() as CaptureData;
      if (!response.ok) throw new Error('No se pudieron cargar los números.');
      this.data.set(result);
      const number = result.numbers.find(item => result.pages.some(page => page.whatsappNumberId === item.id)) || result.numbers[0];
      if (number) this.selectNumber(number.id);
    } catch (reason) { this.error.set(reason instanceof Error ? reason.message : 'Error inesperado.'); }
    finally { this.loading.set(false); }
  }
  private selectNumber(id: string): void {
    this.numberId.set(id); const page = this.data()?.pages.find(item => item.whatsappNumberId === id);
    this.title.set(page?.title || 'Solicita tu cita'); this.description.set(page?.description || 'Cuéntanos qué servicio buscas y cuándo te gustaría venir. El equipo confirmará contigo por WhatsApp.');
    this.servicesText.set(Array.isArray(page?.services) ? page.services.join('\n') : ''); this.enabled.set(page?.isActive || false);
    this.url.set(page ? `${window.location.origin}/solicitar/${page.slug}` : '');
  }
}
