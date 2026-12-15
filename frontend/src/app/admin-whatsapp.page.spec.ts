import { TestBed } from '@angular/core/testing';
import { AdminWhatsAppPage } from './admin-whatsapp.page';

const accounts = [
  { id: 'account-one', displayName: 'WABA principal', businessAccountId: 'waba-1', apiVersion: 'v24.0', isActive: true, numbers: [], maskedAccessToken: '••••1234', encryptedAtRest: true },
  { id: 'account-two', displayName: 'WABA ventas', businessAccountId: 'waba-2', apiVersion: 'v24.0', isActive: true, numbers: [], maskedAccessToken: '••••5678', encryptedAtRest: true },
];

function accountData(selectedAccountId: string) {
  const selected = accounts.find((account) => account.id === selectedAccountId)!;
  return {
    accounts,
    selectedAccountId,
    account: {
      id: selected.id,
      displayName: selected.displayName,
      businessAccountId: selected.businessAccountId,
      apiVersion: selected.apiVersion,
      isActive: selected.isActive,
      maskedAccessToken: selected.maskedAccessToken,
      maskedVerifyToken: '••••1234',
      encryptedAtRest: selected.encryptedAtRest,
    },
    numbers: [],
    usage: [],
    suggestedNumberId: null,
  };
}

describe('AdminWhatsAppPage WABA selector', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps WABA selection pending until Apply and confirms the returned account', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      const result = url.includes('account-two') ? accountData('account-two') : accountData('account-one');
      return { ok: true, json: async () => result } as Response;
    });

    await TestBed.configureTestingModule({ imports: [AdminWhatsAppPage] }).compileComponents();
    const fixture = TestBed.createComponent(AdminWhatsAppPage);
    await fixture.whenStable();
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    const select = page.querySelector('.wa-account-switch select') as HTMLSelectElement;
    const apply = page.querySelector('.wa-account-switch button') as HTMLButtonElement;
    expect(select.value).toBe('account-one');
    expect(apply.disabled).toBe(true);
    expect(page.querySelector('.wa-account-switch')?.textContent).toContain('La línea activa del panel se cambia por separado');

    select.value = 'account-two';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(select.value).toBe('account-two');
    expect(apply.disabled).toBe(false);
    expect(requestedUrls).toEqual(['/admin/whatsapp']);

    apply.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(requestedUrls).toEqual(['/admin/whatsapp', '/admin/whatsapp?accountId=account-two']);
    expect(select.value).toBe('account-two');
    expect(apply.disabled).toBe(true);
    expect(page.querySelector('.wa-account-card')?.textContent).toContain('WABA ventas');
    fixture.destroy();
  });
});
