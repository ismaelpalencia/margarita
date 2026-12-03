import { Component, EventEmitter, computed, signal } from '@angular/core';

type BuilderMode = 'visual' | 'json';
type FlowFieldType = 'text' | 'email' | 'phone' | 'textarea' | 'single-choice' | 'multiple-choice';

interface BuilderField {
  id: string;
  key: string;
  label: string;
  type: FlowFieldType;
  required: boolean;
  sensitive: boolean;
  options: string[];
}

interface BuilderScreen {
  id: string;
  title: string;
  buttonLabel: string;
  fields: BuilderField[];
}

const FIELD_TYPE_LABELS: Record<FlowFieldType, string> = {
  text: 'Texto corto', email: 'Correo', phone: 'Teléfono', textarea: 'Texto largo',
  'single-choice': 'Una opción', 'multiple-choice': 'Varias opciones',
};

function sampleScreens(): BuilderScreen[] {
  return [{
    id: 'SCREEN_1', title: 'Cuéntanos qué necesitas', buttonLabel: 'Enviar solicitud',
    fields: [
      { id: 'field_1', key: 'name', label: 'Nombre', type: 'text', required: true, sensitive: false, options: [] },
      { id: 'field_2', key: 'phone', label: 'Teléfono', type: 'phone', required: true, sensitive: false, options: [] },
      { id: 'field_3', key: 'request', label: '¿En qué podemos ayudarte?', type: 'textarea', required: true, sensitive: false, options: [] },
    ],
  }];
}

function optionsForField(field: BuilderField): Array<{ id: string; title: string }> {
  return field.options.map((title, index) => ({ id: `OPTION_${index + 1}`, title }));
}

function toFlowJson(screens: BuilderScreen[]): Record<string, unknown> {
  const serializedScreens = screens.map((screen, screenIndex) => {
    const previousFields = screens.slice(0, screenIndex).flatMap((previous) => previous.fields);
    const lastScreen = screenIndex === screens.length - 1;
    const fieldComponents = screen.fields.map((field) => {
      if (field.type === 'single-choice' || field.type === 'multiple-choice') {
        return {
          type: field.type === 'single-choice' ? 'RadioButtonsGroup' : 'CheckboxGroup',
          name: field.key,
          label: field.label,
          required: field.required,
          'data-source': optionsForField(field),
        };
      }
      if (field.type === 'textarea') {
        return { type: 'TextArea', name: field.key, label: field.label, required: field.required };
      }
      const inputType = field.type === 'email' ? 'email' : field.type === 'phone' ? 'phone' : 'text';
      return { type: 'TextInput', name: field.key, label: field.label, 'input-type': inputType, required: field.required };
    });
    const actionPayload: Record<string, string> = {};
    for (const field of previousFields) actionPayload[field.key] = `\${data.${field.key}}`;
    for (const field of screen.fields) actionPayload[field.key] = `\${form.${field.key}}`;
    const footer = {
      type: 'Footer',
      label: screen.buttonLabel.trim() || (lastScreen ? 'Enviar' : 'Continuar'),
      'on-click-action': lastScreen
        ? { name: 'complete', payload: actionPayload }
        : { name: 'navigate', next: { type: 'screen', name: screens[screenIndex + 1].id }, payload: actionPayload },
    };
    const data: Record<string, { type: string; __example__: string | string[]; items?: { type: string } }> = {};
    for (const field of previousFields) {
      data[field.key] = field.type === 'multiple-choice'
        ? { type: 'array', items: { type: 'string' }, __example__: ['OPTION_1'] }
        : { type: 'string', __example__: 'Respuesta' };
    }
    const serializedScreen: Record<string, unknown> = {
      id: screen.id,
      title: screen.title.trim(),
      ...(lastScreen ? { terminal: true, success: true } : {}),
      ...(previousFields.length ? { data } : {}),
      layout: {
        type: 'SingleColumnLayout',
        children: [{ type: 'Form', name: `form_${screenIndex + 1}`, children: [...fieldComponents, footer] }],
      },
    };
    const sensitive = screen.fields.filter((field) => field.sensitive).map((field) => field.key);
    if (sensitive.length) serializedScreen['sensitive'] = sensitive;
    return serializedScreen;
  });
  return { version: '7.3', screens: serializedScreens };
}

function validateScreens(screens: BuilderScreen[]): string[] {
  const errors: string[] = [];
  if (!screens.length) return ['Agrega por lo menos una pantalla.'];
  const keys = new Set<string>();
  for (const [screenIndex, screen] of screens.entries()) {
    const title = screen.title.trim();
    if (!title) errors.push(`La pantalla ${screenIndex + 1} necesita un título.`);
    if (title.length > 20) errors.push(`El título de la pantalla ${screenIndex + 1} no puede pasar de 20 caracteres.`);
    if (!screen.fields.length) errors.push(`Agrega al menos un campo a la pantalla ${screenIndex + 1}.`);
    if (screen.fields.length > 10) errors.push(`La pantalla ${screenIndex + 1} tiene más de 10 campos.`);
    if (!screen.buttonLabel.trim()) errors.push(`Define el texto del botón en la pantalla ${screenIndex + 1}.`);
    if (screen.buttonLabel.trim().length > 30) errors.push(`El botón de la pantalla ${screenIndex + 1} no puede pasar de 30 caracteres.`);
    for (const field of screen.fields) {
      const fieldLabel = field.label.trim() || field.key || 'Campo sin nombre';
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(field.key)) errors.push(`“${fieldLabel}”: usa una clave que empiece con letra y contenga sólo letras, números o guion bajo.`);
      if (keys.has(field.key)) errors.push(`La clave “${field.key}” está repetida; cada respuesta necesita una clave única.`);
      keys.add(field.key);
      if (!field.label.trim()) errors.push(`Completa la etiqueta del campo “${field.key}”.`);
      if (field.label.trim().length > 80) errors.push(`La etiqueta “${field.label.trim()}” no puede pasar de 80 caracteres.`);
      if (field.type.includes('choice')) {
        const options = field.options.map((option) => option.trim()).filter(Boolean);
        if (options.length < 2) errors.push(`“${fieldLabel}”: agrega al menos dos opciones.`);
        if (options.length > 20) errors.push(`“${fieldLabel}”: usa 20 opciones o menos.`);
        if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== options.length) errors.push(`“${fieldLabel}”: elimina las opciones duplicadas.`);
        if (options.some((option) => option.length > 30)) errors.push(`“${fieldLabel}”: cada opción debe tener 30 caracteres o menos.`);
      }
    }
  }
  return errors;
}

@Component({
  selector: 'app-whatsapp-flow-builder',
  standalone: true,
  template: `
    <section class="builder" aria-labelledby="flow-builder-title">
      <header class="builder-head">
        <div><span class="builder-eyebrow">CREADOR DE WHATSAPP FLOWS</span><h3 id="flow-builder-title">Diseña el formulario en Margarita</h3><p>Arma pantallas y campos; el editor genera el JSON de Flow para Meta.</p></div>
        <button type="button" class="builder-reset" (click)="resetBuilder()">Nuevo Flow</button>
      </header>
      <div class="builder-tabs" role="tablist" aria-label="Modo de creación">
        <button type="button" role="tab" [attr.aria-selected]="mode() === 'visual'" [class.active]="mode() === 'visual'" (click)="setMode('visual')">Editor visual</button>
        <button type="button" role="tab" [attr.aria-selected]="mode() === 'json'" [class.active]="mode() === 'json'" (click)="setMode('json')">JSON avanzado</button>
      </div>
      <div class="builder-meta">
        <label>Nombre del Flow<input maxlength="60" [value]="name()" (input)="setName($event)" placeholder="Solicitud de información" autocomplete="off"></label>
        <label>Categoría<select [value]="category()" (change)="setCategory($event)"><option value="SIGN_UP">Registro</option><option value="SIGN_IN">Inicio de sesión</option><option value="APPOINTMENT_BOOKING">Reservar cita</option><option value="LEAD_GENERATION">Captar prospectos</option><option value="CONTACT_US">Contacto</option><option value="CUSTOMER_SUPPORT">Atención al cliente</option><option value="SURVEY">Encuesta</option><option value="OTHER">Otro</option></select></label>
      </div>
      @if (mode() === 'visual') {
        <div class="builder-workspace">
          <nav class="screen-nav" aria-label="Pantallas del formulario">
            <div class="screen-nav-head"><strong>Pantallas</strong><span>{{ screens().length }}/5</span></div>
            @for (screen of screens(); track screen.id; let index = $index) {
              <button type="button" class="screen-nav-item" [class.selected]="activeScreenIndex() === index" (click)="selectScreen(index)"><span class="screen-index">{{ index + 1 }}</span><span>{{ screen.title || 'Pantalla sin título' }}</span></button>
            }
            <button type="button" class="screen-add" [disabled]="screens().length >= 5" (click)="addScreen()">＋ Agregar pantalla</button>
          </nav>
          @if (activeScreen(); as screen) {
            <div class="screen-editor">
              <div class="screen-editor-head"><div><small>PANTALLA {{ activeScreenIndex() + 1 }} DE {{ screens().length }}</small><h4>Contenido y campos</h4></div>@if (screens().length > 1) { <button type="button" class="remove-screen" (click)="removeScreen(screen.id)">Eliminar pantalla</button> }</div>
              <label class="builder-label">Título de pantalla<input maxlength="20" [value]="screen.title" (input)="updateScreen(screen.id, 'title', $event)"></label>
              <div class="field-list">
                @for (field of screen.fields; track field.id; let fieldIndex = $index) {
                  <article class="field-editor">
                    <header><strong>Campo {{ fieldIndex + 1 }}</strong><button type="button" class="remove-field" [attr.aria-label]="'Eliminar campo ' + (fieldIndex + 1)" (click)="removeField(screen.id, field.id)">Eliminar</button></header>
                    <div class="field-grid">
                      <label>Etiqueta<input maxlength="80" [value]="field.label" (input)="updateField(screen.id, field.id, 'label', $event)"></label>
                      <label>Tipo<select [value]="field.type" (change)="updateFieldType(screen.id, field.id, $event)">@for (type of fieldTypes; track type.value) { <option [value]="type.value">{{ type.label }}</option> }</select></label>
                      <label>Clave de respuesta<input maxlength="40" [value]="field.key" (input)="updateField(screen.id, field.id, 'key', $event)" spellcheck="false"><small>Se usará como nombre del dato recibido.</small></label>
                    </div>
                    @if (field.type.includes('choice')) { <label class="options-label">Opciones, una por línea<textarea rows="3" [value]="field.options.join('\n')" (input)="updateOptions(screen.id, field.id, $event)" placeholder="Ventas&#10;Soporte"></textarea></label> }
                    <div class="field-flags"><label><input type="checkbox" [checked]="field.required" (change)="updateFieldFlag(screen.id, field.id, 'required', $event)"> Obligatorio</label><label><input type="checkbox" [checked]="field.sensitive" (change)="updateFieldFlag(screen.id, field.id, 'sensitive', $event)"> Dato sensible</label></div>
                    @if (field.sensitive) { <small class="sensitive-help">Meta lo ocultará en el resumen que ve el cliente. Margarita conserva la respuesta cifrada dentro del mensaje.</small> }
                  </article>
                } @empty { <p class="builder-empty">Agrega un campo para empezar a capturar respuestas.</p> }
              </div>
              <div class="screen-editor-foot"><button type="button" class="add-field" [disabled]="screen.fields.length >= 10" (click)="addField(screen.id)">＋ Agregar campo</button><label>Texto del botón<input maxlength="30" [value]="screen.buttonLabel" (input)="updateScreen(screen.id, 'buttonLabel', $event)"></label></div>
            </div>
          }
          <aside class="flow-preview" aria-label="Vista previa aproximada">
            <div class="preview-heading"><span>VISTA PREVIA</span><small>Aproximada</small></div>
            <div class="phone-preview"><div class="phone-top"><span>WhatsApp</span><span>⋮</span></div><div class="phone-content"><span class="preview-business">Tu negocio</span><h4>{{ activeScreen().title || 'Título de pantalla' }}</h4>@for (field of activeScreen().fields; track field.id) { <div class="preview-field"><small>{{ field.label || 'Etiqueta del campo' }}@if (field.required) { <b>*</b> }</small>@if (field.type.includes('choice')) { @for (option of field.options; track $index) { <span class="preview-option">◯ {{ option || 'Opción' }}</span> } } @else { <span class="preview-input">{{ field.type === 'textarea' ? 'Escribe una respuesta…' : 'Tu respuesta' }}</span> }</div> }<span class="preview-submit">{{ activeScreen().buttonLabel || 'Continuar' }}</span></div></div>
            @if (screens().length > 1) { <small class="preview-paging">Pantalla {{ activeScreenIndex() + 1 }} de {{ screens().length }}</small> }
          </aside>
        </div>
        <details class="generated-json"><summary>Ver JSON generado</summary><pre>{{ generatedJson() }}</pre></details>
      } @else {
        <div class="json-advanced"><p>El modo avanzado acepta JSON de Flow de Meta. Margarita bloquea acciones <code>data_exchange</code> y endpoints, que aún no están implementados. Al volver al editor visual, el texto avanzado se conserva, pero el guardado visual usa el constructor.</p><textarea aria-label="JSON de WhatsApp Flow" spellcheck="false" [value]="advancedJson()" (input)="setAdvancedJson($event)"></textarea></div>
      }
      @if (validationErrors().length) { <section class="validation-box" aria-live="polite"><strong>Revisa estos puntos antes de crear</strong><ul>@for (issue of validationErrors(); track issue) { <li>{{ issue }}</li> }</ul></section> }
      @if (saveError()) { <p class="save-error" role="alert">{{ saveError() }}</p> }
      @if (saveNotice()) { <p class="save-notice" role="status">{{ saveNotice() }}</p> }
      <footer class="builder-actions"><p>Esto crea un borrador en Meta. La publicación y sus requisitos se revisan después.</p><button type="button" [disabled]="saving()" (click)="createDraft()">{{ saving() ? 'Creando borrador…' : 'Crear borrador en Meta' }}</button></footer>
    </section>
  `,
  styles: [`
    :host{display:block}.builder{display:grid;gap:15px;margin-top:14px;padding:17px;border:1px solid #dce8df;border-radius:12px;background:#fff}.builder-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}.builder-eyebrow{color:#a27b2e;font-size:10px;font-weight:750;letter-spacing:.1em}.builder-head h3{margin:4px 0;color:#204438;font-family:Georgia,serif;font-size:20px}.builder-head p{margin:0;color:#708078;font-size:12px}.builder button{font:inherit;cursor:pointer}.builder button:disabled{opacity:.55;cursor:not-allowed}.builder-reset,.remove-screen,.remove-field{padding:7px 9px;border:1px solid #dfe8e2;border-radius:7px;color:#566d60;background:#f8faf8;font-size:11px}.builder-tabs{display:flex;gap:5px;border-bottom:1px solid #e7eee9}.builder-tabs button{padding:9px 12px;border:0;border-bottom:2px solid transparent;color:#74827a;background:transparent;font-size:12px}.builder-tabs button.active{border-bottom-color:#247653;color:#22694b;font-weight:700}.builder-meta{display:grid;grid-template-columns:2fr 1fr;gap:12px}.builder label{display:grid;gap:5px;color:#52675b;font-size:11px;font-weight:650}.builder :is(input:not([type=checkbox]),select,textarea){width:100%;min-width:0;padding:9px 10px;border:1px solid #d7e2da;border-radius:7px;color:#354c40;background:#fff;font:inherit;font-size:12px}.builder :is(input,select,textarea):focus-visible{outline:3px solid #f0d9a5;outline-offset:1px;border-color:#ad873b}.builder-workspace{display:grid;grid-template-columns:180px minmax(260px,1fr) minmax(190px,.72fr);gap:13px;align-items:start}.screen-nav,.screen-editor,.flow-preview{min-width:0;padding:12px;border:1px solid #e2eae4;border-radius:9px;background:#fafcfb}.screen-nav{display:grid;gap:7px}.screen-nav-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;color:#3e5a4a;font-size:12px}.screen-nav-head span{color:#78867f;font-size:10px}.screen-nav-item{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px;border:1px solid transparent;border-radius:7px;text-align:left;color:#607268;background:transparent;font-size:11px}.screen-nav-item span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.screen-nav-item.selected{border-color:#cfdfd3;color:#286448;background:#edf6ef;font-weight:700}.screen-index{display:grid;width:22px;height:22px;flex:none;place-items:center;border-radius:50%;background:#e7eee8;color:#52675a;font-size:10px}.screen-add,.add-field{justify-self:start;padding:7px 9px;border:1px solid #d6e5d9;border-radius:7px;color:#286448;background:#f1f8f2;font-size:11px;font-weight:700}.screen-editor{display:grid;gap:12px}.screen-editor-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.screen-editor-head small{color:#a27b2e;font-size:9px;font-weight:700;letter-spacing:.08em}.screen-editor-head h4{margin:3px 0;color:#365644;font-size:14px}.builder-label{max-width:420px}.field-list{display:grid;gap:9px}.field-editor{display:grid;gap:10px;padding:11px;border:1px solid #e4ebe5;border-radius:8px;background:#fff}.field-editor>header{display:flex;align-items:center;justify-content:space-between;color:#4e6457;font-size:11px}.field-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}.field-grid label:first-child{grid-column:1/-1}.field-grid small{color:#87938b;font-size:9px;font-weight:450}.options-label textarea{resize:vertical}.field-flags{display:flex;flex-wrap:wrap;gap:14px}.field-flags label{display:flex;align-items:center;gap:5px;font-size:10px}.field-flags input{accent-color:#2b7652}.sensitive-help{color:#8a6a2c;font-size:10px;line-height:1.45}.screen-editor-foot{display:flex;align-items:end;justify-content:space-between;gap:10px}.screen-editor-foot label{max-width:230px}.builder-empty{margin:0;padding:12px;border:1px dashed #d8e3da;border-radius:7px;color:#77867c;font-size:11px}.flow-preview{display:grid;gap:8px}.phone-preview{overflow:hidden;min-height:300px;border:5px solid #233b32;border-radius:18px;background:#f4f6f4;box-shadow:0 3px 8px #203b2a12}.phone-top{display:flex;justify-content:space-between;padding:9px 10px;color:#fff;background:#17674d;font-size:11px;font-weight:700}.phone-content h4{margin:0;color:#28483a;font-size:15px}.preview-field{display:grid;gap:5px}.preview-input,.preview-option{min-height:32px;padding:8px;border:1px solid #d7e0d9;border-radius:6px;color:#849189;background:#fff;font-size:10px}.preview-option{display:flex;align-items:center;gap:7px}.preview-submit{margin-top:4px;padding:9px;border-radius:7px;text-align:center;color:#fff;background:#217653;font-size:10px;font-weight:700}.generated-json{padding-top:10px;border-top:1px solid #e9efeb}.generated-json summary{color:#53695c;font-size:11px;font-weight:650;cursor:pointer}.json-advanced{display:grid;gap:8px}.json-advanced p{margin:0;color:#74663f;font-size:11px;line-height:1.55}.json-advanced textarea{min-height:300px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px}.validation-box,.save-error{padding:10px 12px;border:1px solid #edcfcb;border-radius:8px;color:#853e35;background:#fff3f1;font-size:11px}.validation-box strong{display:block}.validation-box ul{display:grid;gap:4px;margin:6px 0 0;padding-left:18px}.save-notice{padding:9px 11px;border-radius:8px;color:#286448;background:#edf7ef;font-size:11px}.builder-actions{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:12px;border-top:1px solid #e7eee9}.builder-actions p{margin:0;color:#718078;font-size:10px;line-height:1.45}.builder-actions button{min-height:36px;padding:0 13px;border:0;border-radius:8px;color:#fff;background:#19634d;font-size:11px;font-weight:700}.builder-actions button:hover:not(:disabled){filter:brightness(.95)}
    @media(max-width:950px){.builder-workspace{grid-template-columns:160px minmax(0,1fr)}.flow-preview{grid-column:1/-1}.phone-preview{max-width:340px;min-height:240px;margin:auto;width:100%}.builder-actions{align-items:flex-start;flex-direction:column}.builder-actions button{width:100%}}
    @media(max-width:620px){.builder{padding:12px}.builder-head{display:grid}.builder-reset{justify-self:start}.builder-meta,.builder-workspace{grid-template-columns:1fr}.screen-nav{grid-template-columns:1fr 1fr}.screen-nav-head,.screen-add{grid-column:1/-1}.screen-nav-item{min-width:0}.field-grid{grid-template-columns:1fr}.field-grid label:first-child{grid-column:auto}.screen-editor-foot{align-items:stretch;flex-direction:column}.screen-editor-foot label{max-width:none}.flow-preview{grid-column:auto}.builder-tabs button{flex:1;padding-inline:6px}.builder-actions p{font-size:11px}}
    @media(prefers-reduced-motion:reduce){.builder *{scroll-behavior:auto!important;transition:none!important}}
    :host-context(html[data-theme="dark"]) .builder{border-color:#34423a;background:#1a2420;color:#e7eee9}:host-context(html[data-theme="dark"]) .builder :is(h3,h4){color:#e7eee9}:host-context(html[data-theme="dark"]) .builder :is(p,.screen-nav-head,.screen-editor-head h4,.field-editor>header,.builder-label,.builder label,.generated-json summary){color:#bdc9c1}:host-context(html[data-theme="dark"]) .builder :is(.screen-nav,.screen-editor,.flow-preview,.field-editor,.phone-preview){border-color:#34423a;background:#202c26}:host-context(html[data-theme="dark"]) .builder :is(input:not([type=checkbox]),select,textarea){border-color:#3c4b42;background:#17211c;color:#e5ede7}:host-context(html[data-theme="dark"]) .screen-nav-item{color:#bdc9c1}:host-context(html[data-theme="dark"]) .screen-nav-item.selected{border-color:#47785b;background:#243e30;color:#d8f0dd}:host-context(html[data-theme="dark"]) .phone-content h4{color:#e7eee9}:host-context(html[data-theme="dark"]) .preview-input,:host-context(html[data-theme="dark"]) .preview-option{border-color:#3c4b42;background:#17211c;color:#bdc9c1}:host-context(html[data-theme="dark"]) .builder .json-advanced p,:host-context(html[data-theme="dark"]) .builder .sensitive-help{color:#ead59d}
  `],
})
export class WhatsAppFlowBuilderComponent {
  readonly created = new EventEmitter<void>();
  protected readonly mode = signal<BuilderMode>('visual');
  protected readonly name = signal('');
  protected readonly category = signal('LEAD_GENERATION');
  protected readonly screens = signal(sampleScreens());
  protected readonly activeScreenIndex = signal(0);
  protected readonly advancedJson = signal('');
  protected readonly advancedEdited = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');
  protected readonly saveNotice = signal('');
  protected readonly generatedJson = computed(() => JSON.stringify(toFlowJson(this.screens()), null, 2));
  protected readonly activeScreen = computed(() => this.screens()[this.activeScreenIndex()] ?? null);
  protected readonly validationErrors = computed(() => {
    const errors: string[] = [];
    if (!this.name().trim()) errors.push('Escribe el nombre del Flow.');
    if (this.name().trim().length > 60) errors.push('El nombre no puede pasar de 60 caracteres.');
    if (this.mode() === 'visual') errors.push(...validateScreens(this.screens()));
    return errors;
  });
  protected readonly fieldTypes = Object.entries(FIELD_TYPE_LABELS).map(([value, label]) => ({ value, label }));
  private nextFieldId = 4;
  private nextScreenId = 2;

  protected setMode(mode: BuilderMode): void {
    if (mode === 'json' && !this.advancedEdited()) this.advancedJson.set(this.generatedJson());
    this.mode.set(mode);
    this.saveError.set('');
  }
  protected setName(event: Event): void { this.name.set((event.target as HTMLInputElement).value); }
  protected setCategory(event: Event): void { this.category.set((event.target as HTMLSelectElement).value); }
  protected setAdvancedJson(event: Event): void { this.advancedJson.set((event.target as HTMLTextAreaElement).value); this.advancedEdited.set(true); }
  protected selectScreen(index: number): void { this.activeScreenIndex.set(index); }
  protected updateScreen(id: string, key: 'title' | 'buttonLabel', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.screens.update((screens) => screens.map((screen) => screen.id === id ? { ...screen, [key]: value } : screen));
  }
  protected addScreen(): void {
    if (this.screens().length >= 5) return;
    const index = this.nextScreenId++;
    this.screens.update((screens) => [...screens, { id: `SCREEN_${index}`, title: `Pantalla ${index}`, buttonLabel: 'Continuar', fields: [] }]);
    this.activeScreenIndex.set(this.screens().length - 1);
  }
  protected removeScreen(id: string): void {
    if (this.screens().length <= 1) return;
    const next = this.screens().filter((screen) => screen.id !== id);
    this.screens.set(next);
    this.activeScreenIndex.set(Math.min(this.activeScreenIndex(), next.length - 1));
  }
  protected addField(screenId: string): void {
    const id = this.nextFieldId++;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen,
      fields: [...screen.fields, { id: `field_${id}`, key: `field_${id}`, label: '', type: 'text', required: false, sensitive: false, options: [] }],
    } : screen));
  }
  protected removeField(screenId: string, fieldId: string): void {
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, fields: screen.fields.filter((field) => field.id !== fieldId) } : screen));
  }
  protected updateField(screenId: string, fieldId: string, key: 'label' | 'key', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, fields: screen.fields.map((field) => field.id === fieldId ? { ...field, [key]: value } : field),
    } : screen));
  }
  protected updateFieldType(screenId: string, fieldId: string, event: Event): void {
    const type = (event.target as HTMLSelectElement).value as FlowFieldType;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, fields: screen.fields.map((field) => field.id === fieldId ? { ...field, type } : field),
    } : screen));
  }
  protected updateOptions(screenId: string, fieldId: string, event: Event): void {
    const options = (event.target as HTMLTextAreaElement).value.split(/\r?\n/);
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, fields: screen.fields.map((field) => field.id === fieldId ? { ...field, options } : field),
    } : screen));
  }
  protected updateFieldFlag(screenId: string, fieldId: string, key: 'required' | 'sensitive', event: Event): void {
    const value = (event.target as HTMLInputElement).checked;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, fields: screen.fields.map((field) => field.id === fieldId ? { ...field, [key]: value } : field),
    } : screen));
  }
  protected resetBuilder(): void {
    this.name.set(''); this.category.set('LEAD_GENERATION'); this.screens.set(sampleScreens());
    this.activeScreenIndex.set(0); this.advancedJson.set(''); this.advancedEdited.set(false);
    this.saveError.set(''); this.saveNotice.set(''); this.mode.set('visual'); this.nextFieldId = 4; this.nextScreenId = 2;
  }
  protected async createDraft(): Promise<void> {
    this.saveError.set(''); this.saveNotice.set('');
    if (this.validationErrors().length) { this.saveError.set(this.validationErrors()[0]); return; }
    let flowJson: Record<string, unknown>;
    if (this.mode() === 'json') {
      try {
        const parsed: unknown = JSON.parse(this.advancedJson());
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
        if (usesUnsupportedEndpoint(parsed)) throw new Error('unsupported_endpoint');
        flowJson = parsed as Record<string, unknown>;
      } catch (error) {
        this.saveError.set(error instanceof Error && error.message === 'unsupported_endpoint'
          ? 'Este Flow usa intercambio de datos o un endpoint, que aún no está disponible en Margarita.'
          : 'El JSON debe ser un objeto válido y no usar endpoints de intercambio de datos.');
        return;
      }
    } else {
      flowJson = toFlowJson(this.screens());
    }
    this.saving.set(true);
    try {
      const response = await fetch('/admin/whatsapp/flows', {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.name().trim(), categories: [this.category()], flowJson }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'Meta no pudo crear el borrador. Revisa los campos y vuelve a intentarlo.');
      this.saveNotice.set('Borrador creado en Meta. Revisa el estado y los errores de validación antes de publicarlo.');
      this.created.emit();
    } catch (reason) {
      this.saveError.set(reason instanceof Error ? reason.message : 'No se pudo crear el Flow.');
    } finally { this.saving.set(false); }
  }
}

function usesUnsupportedEndpoint(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(usesUnsupportedEndpoint);
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (record['name'] === 'data_exchange' || 'endpoint_uri' in record || 'data_channel_uri' in record) return true;
  return Object.values(record).some(usesUnsupportedEndpoint);
}
