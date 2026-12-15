import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  afterEach(() => { vi.restoreAllMocks(); document.title = 'Margarita · Panel'; });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the Margarita navigation', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand')?.textContent).toContain('Margarita');
  });

  it('keeps automation in settings and provides theme and logout controls', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('a[href="/panel/admin/ai"]')?.textContent).toContain('Automatización');
    expect(compiled.querySelector('.theme-toggle[aria-label="Activar modo nocturno"]')).toBeTruthy();
    expect(compiled.querySelector('.topbar-logout form, form.topbar-logout[action="/auth/logout"]')).toBeTruthy();
  });

  it('shows the logged-in user initial and updates the breadcrumb on panel navigation', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const body = url === '/panel/shell'
        ? { role: 'ADMIN', userName: 'Eduardo Fernández', collectionsEnabled: true, activeNumberId: null, numbers: [], unreadTotal: 0, unassignedCount: 0 }
        : url === '/admin/leads'
          ? { leads: [], statuses: [], currentStatus: 'ALL', settings: { leadsEnabled: false, leadWebhookUrl: '', hasWebhookSecret: false, leadSheetsWebhookUrl: '', hasSheetsSecret: false }, contacts: [], csvColumns: [] }
          : { notifySoundEnabled: false, notifyBrowserEnabled: false };
      return { ok: true, json: async () => body } as Response;
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('.avatar')?.textContent?.trim()).toBe('E');
    await router.navigateByUrl('/panel/admin/leads');
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.breadcrumbs')?.textContent).toContain('Leads');
    expect((fixture.nativeElement as HTMLElement).querySelector('app-admin-leads-page h1')?.textContent).toContain('Leads');
    fixture.destroy();
  });

  it('shows the initial unread total in the browser tab title', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const body = String(input) === '/panel/shell'
        ? { role: 'ADMIN', userName: 'Eduardo', collectionsEnabled: true, activeNumberId: null, numbers: [], unreadTotal: 3, unassignedCount: 0 }
        : { notifySoundEnabled: false, notifySoundType: 'classic', notifyBrowserEnabled: false };
      return { ok: true, json: async () => body } as Response;
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(document.title).toBe('(3) Margarita');
    fixture.destroy();
  });

  it('applies the selected WhatsApp number and confirms it from the refreshed shell', async () => {
    let activeNumberId = 'number-main';
    let submittedBody: { numberId?: string } | null = null;
    const numbers = [
      { id: 'number-main', displayName: 'Principal', phoneNumber: '+5215550000000', businessAccountName: 'WABA principal', businessAccountId: 'waba-main', unreadCount: 0 },
      { id: 'number-other', displayName: 'Ventas', phoneNumber: '+5215550000001', businessAccountName: 'WABA secundaria', businessAccountId: 'waba-secondary', unreadCount: 2 },
    ];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/panel/shell') {
        return { ok: true, json: async () => ({ role: 'ADMIN', userName: 'Eduardo', collectionsEnabled: true, activeNumberId, numbers, unreadTotal: 0, unassignedCount: 0 }) } as Response;
      }
      if (url === '/admin/number/switch') {
        submittedBody = JSON.parse(String(init?.body)) as { numberId?: string };
        activeNumberId = submittedBody.numberId || activeNumberId;
        return { ok: true, json: async () => ({ ok: true, activeNumberId }) } as Response;
      }
      return { ok: true, json: async () => ({ notifySoundEnabled: false, notifyBrowserEnabled: false }) } as Response;
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const select = page.querySelector('.number-switch select') as HTMLSelectElement;
    select.value = 'number-other';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();

    // A message arriving after selection only changes badges. It must not
    // reset the pending phone or disable the explicit Apply action.
    const appForTest = fixture.componentInstance as unknown as { updateBadges: (payload: unknown) => void };
    appForTest.updateBadges({ dashboardUnread: 1, unreadByNumber: { 'number-other': 1 }, unassignedByNumber: {} });
    fixture.detectChanges();
    expect(select.value).toBe('number-other');

    const apply = page.querySelector('.number-switch button[type="submit"]') as HTMLButtonElement;
    expect(apply.disabled).toBe(false);
    apply.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(submittedBody).toEqual({ numberId: 'number-other', redirectTo: '/panel/admin/dashboard' });
    expect((page.querySelector('.number-switch select') as HTMLSelectElement).value).toBe('number-other');
    expect(apply.textContent).toContain('Aplicar');

    const reload = vi.spyOn(fixture.componentInstance as unknown as { reloadNumberDashboard: () => void }, 'reloadNumberDashboard').mockImplementation(() => {});
    Object.defineProperty(TestBed.inject(Router), 'url', { configurable: true, get: () => '/panel/admin/dashboard' });
    select.value = 'number-main';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    apply.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledOnce();
    expect((page.querySelector('.number-switch select') as HTMLSelectElement).value).toBe('number-main');
    fixture.destroy();
  });

  it('opens every remaining panel from the Más sheet and closes it with Escape', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const toggle = page.querySelector('#mobile-more-toggle') as HTMLButtonElement;
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const sheet = page.querySelector('#mobile-more-navigation');
    expect(sheet).toBeTruthy();
    for (const label of ['Etiquetas', 'Respuestas rápidas', 'Plantillas', 'Equipo', 'WhatsApp', 'Respaldos', 'Servicio', 'Bitácora', 'Campañas', 'Automatización']) {
      expect(sheet?.textContent).toContain(label);
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(page.querySelector('#mobile-more-navigation')).toBeNull();
    fixture.destroy();
  });
});
