import { Component, computed, effect, input, output, signal, ElementRef, ViewChild } from '@angular/core';

type FlowFieldType = 'text' | 'email' | 'phone' | 'textarea' | 'single-choice' | 'multiple-choice';

interface BuilderField {
  kind: 'field';
  id: string;
  key: string;
  label: string;
  type: FlowFieldType;
  required: boolean;
  sensitive: boolean;
  options: string[];
}

type FlowTextVariant = 'heading' | 'body' | 'caption';

interface BuilderTextBlock {
  kind: 'text';
  id: string;
  variant: FlowTextVariant;
  text: string;
  markdown: boolean;
}

type BuilderElement = BuilderField | BuilderTextBlock;

interface BuilderScreen {
  id: string;
  title: string;
  buttonLabel: string;
  elements: BuilderElement[];
}

type FlowSuggestionField = Omit<BuilderField, 'kind'>;
interface FlowSuggestionScreen { id: string; title: string; buttonLabel: string; fields: FlowSuggestionField[] }
interface FlowSuggestion { name: string; category: string; screens: FlowSuggestionScreen[] }
export interface EditableWhatsAppFlow { id: string; name: string; categories: string[]; flowJson: Record<string, unknown> }

const FIELD_TYPE_LABELS: Record<FlowFieldType, string> = {
  text: 'Texto corto', email: 'Correo', phone: 'Teléfono', textarea: 'Texto largo',
  'single-choice': 'Una opción', 'multiple-choice': 'Varias opciones',
};

function sampleScreens(): BuilderScreen[] {
  return [{
    id: 'SCREEN_A', title: 'Tu solicitud', buttonLabel: 'Enviar solicitud',
    elements: [
      { kind: 'text', id: 'text_1', variant: 'heading', text: 'Solicita información', markdown: false },
      { kind: 'text', id: 'text_2', variant: 'body', text: 'Cuéntanos qué necesitas y nuestro equipo se pondrá en contacto contigo.', markdown: false },
      { kind: 'field', id: 'field_1', key: 'name', label: 'Nombre', type: 'text', required: true, sensitive: false, options: [] },
      { kind: 'field', id: 'field_2', key: 'phone', label: 'Teléfono', type: 'phone', required: true, sensitive: false, options: [] },
      { kind: 'field', id: 'field_3', key: 'request', label: '¿En qué podemos ayudarte?', type: 'textarea', required: true, sensitive: false, options: [] },
    ],
  }];
}

function alphabeticId(index: number): string {
  let value = index + 1;
  let letters = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}

function optionsForField(field: BuilderField): Array<{ id: string; title: string }> {
  return field.options.map((title, index) => ({ id: `OPTION_${alphabeticId(index)}`, title }));
}

function isBuilderField(element: BuilderElement): element is BuilderField {
  return element.kind === 'field';
}

function fieldsIn(screen: BuilderScreen): BuilderField[] {
  return screen.elements.filter(isBuilderField);
}

function parseEditableFlow(flow: EditableWhatsAppFlow): { screens: BuilderScreen[]; category: string } | null {
  const rawScreens = flow.flowJson['screens'];
  if (!Array.isArray(rawScreens) || rawScreens.length < 1 || rawScreens.length > 5) return null;
  const usedKeys = new Set<string>();
  const screens: BuilderScreen[] = [];
  let fieldId = 1;
  for (const [screenIndex, candidate] of rawScreens.entries()) {
    if (!candidate || typeof candidate !== 'object') return null;
    const screen = candidate as Record<string, unknown>;
    const layout = screen['layout'] as Record<string, unknown> | undefined;
    const layoutChildren = Array.isArray(layout?.['children']) ? layout['children'] as unknown[] : [];
    if (layoutChildren.length !== 1 || !layoutChildren[0] || typeof layoutChildren[0] !== 'object') return null;
    const form = layoutChildren[0] as Record<string, unknown>;
    if (form['type'] !== 'Form' || !Array.isArray(form['children'])) return null;
    const sensitiveKeys = Array.isArray(screen['sensitive']) ? screen['sensitive'].filter((key): key is string => typeof key === 'string') : [];
    const elements: BuilderElement[] = [];
    let buttonLabel = 'Continuar';
    for (const rawComponent of form['children']) {
      if (!rawComponent || typeof rawComponent !== 'object') return null;
      const component = rawComponent as Record<string, unknown>;
      const type = component['type'];
      if (type === 'Footer') {
        buttonLabel = typeof component['label'] === 'string' ? component['label'] : 'Continuar';
        continue;
      }
      if (type === 'TextHeading' || type === 'TextBody' || type === 'TextCaption') {
        if (typeof component['text'] !== 'string') return null;
        elements.push({
          kind: 'text',
          id: `text_${screenIndex + 1}_${elements.length + 1}`,
          variant: type === 'TextHeading' ? 'heading' : type === 'TextCaption' ? 'caption' : 'body',
          text: component['text'],
          markdown: component['markdown'] === true,
        });
        continue;
      }
      const name = typeof component['name'] === 'string' ? component['name'] : '';
      const label = typeof component['label'] === 'string' ? component['label'] : '';
      if (!name || !label) return null;
      const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase().slice(0, 32) || `campo_${fieldId}`;
      let key = /^[a-z]/.test(normalized) ? normalized : `campo_${normalized}`;
      let suffix = 2;
      while (usedKeys.has(key)) key = `${normalized.slice(0, 27)}_${suffix++}`;
      usedKeys.add(key);
      let fieldType: FlowFieldType;
      let options: string[] = [];
      if (type === 'TextInput') {
        const inputType = component['input-type'];
        fieldType = inputType === 'email' ? 'email' : inputType === 'phone' ? 'phone' : 'text';
      } else if (type === 'TextArea') fieldType = 'textarea';
      else if (type === 'RadioButtonsGroup' || type === 'CheckboxGroup') {
        fieldType = type === 'RadioButtonsGroup' ? 'single-choice' : 'multiple-choice';
        const source = Array.isArray(component['data-source']) ? component['data-source'] : [];
        options = source.flatMap((option) => option && typeof option === 'object' && typeof (option as Record<string, unknown>)['title'] === 'string' ? [(option as Record<string, unknown>)['title'] as string] : []);
      } else return null;
      elements.push({ kind: 'field', id: `field_${fieldId++}`, key, label, type: fieldType, required: component['required'] === true, sensitive: sensitiveKeys.includes(name), options });
    }
    const fields = elements.filter(isBuilderField);
    if (!fields.length || fields.length > 10 || typeof screen['title'] !== 'string' || screen['title'].length > 20) return null;
    screens.push({ id: `SCREEN_${alphabeticId(screenIndex)}`, title: screen['title'], buttonLabel, elements });
  }
  const category = flow.categories.find((value) => ['SIGN_UP', 'SIGN_IN', 'APPOINTMENT_BOOKING', 'LEAD_GENERATION', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER'].includes(value)) || 'OTHER';
  return { screens, category };
}

function toFlowJson(screens: BuilderScreen[]): Record<string, unknown> {
  const serializedScreens = screens.map((screen, screenIndex) => {
    const previousFields = screens.slice(0, screenIndex).flatMap(fieldsIn);
    const lastScreen = screenIndex === screens.length - 1;
    const components = screen.elements.map((element) => {
      if (element.kind === 'text') {
        const type = element.variant === 'heading' ? 'TextHeading' : element.variant === 'caption' ? 'TextCaption' : 'TextBody';
        return { type, text: element.text.trim(), ...(element.markdown && element.variant !== 'heading' ? { markdown: true } : {}) };
      }
      const field = element;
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
    for (const field of fieldsIn(screen)) actionPayload[field.key] = `\${form.${field.key}}`;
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
        ? { type: 'array', items: { type: 'string' }, __example__: ['OPTION_A'] }
        : { type: 'string', __example__: 'Respuesta' };
    }
    const serializedScreen: Record<string, unknown> = {
      id: screen.id,
      title: screen.title.trim(),
      ...(lastScreen ? { terminal: true, success: true } : {}),
      ...(previousFields.length ? { data } : {}),
      layout: {
        type: 'SingleColumnLayout',
        children: [{ type: 'Form', name: `form_${screenIndex + 1}`, children: [...components, footer] }],
      },
    };
    const sensitive = fieldsIn(screen).filter((field) => field.sensitive).map((field) => field.key);
    if (sensitive.length) serializedScreen['sensitive'] = sensitive;
    return serializedScreen;
  });
  return { version: '7.3', screens: serializedScreens };
}

function validateScreens(screens: BuilderScreen[]): string[] {
  const errors: string[] = [];
  if (!screens.length) return ['Agrega por lo menos una pantalla.'];
  const keys = new Set<string>();
  const screenIds = new Set<string>();
  for (const [screenIndex, screen] of screens.entries()) {
    if (!/^[A-Za-z_]+$/.test(screen.id)) errors.push(`El identificador de la pantalla ${screenIndex + 1} debe contener sólo letras y guion bajo.`);
    if (screenIds.has(screen.id)) errors.push(`El identificador de pantalla “${screen.id}” está repetido.`);
    screenIds.add(screen.id);
    const title = screen.title.trim();
    if (!title) errors.push(`La pantalla ${screenIndex + 1} necesita un título.`);
    if (title.length > 20) errors.push(`El título de la pantalla ${screenIndex + 1} no puede pasar de 20 caracteres.`);
    const fields = fieldsIn(screen);
    if (!fields.length) errors.push(`Agrega al menos un campo a la pantalla ${screenIndex + 1}.`);
    if (fields.length > 10) errors.push(`La pantalla ${screenIndex + 1} tiene más de 10 campos.`);
    if (screen.elements.length + 2 > 50) errors.push(`La pantalla ${screenIndex + 1} supera el máximo de 50 componentes de WhatsApp.`);
    if (!screen.buttonLabel.trim()) errors.push(`Define el texto del botón en la pantalla ${screenIndex + 1}.`);
    if (screen.buttonLabel.trim().length > 30) errors.push(`El botón de la pantalla ${screenIndex + 1} no puede pasar de 30 caracteres.`);
    for (const element of screen.elements) {
      if (element.kind === 'text') {
        const text = element.text.trim();
        const maxLength = element.variant === 'heading' ? 80 : element.variant === 'caption' ? 409 : 4096;
        const typeLabel = element.variant === 'heading' ? 'encabezado' : element.variant === 'caption' ? 'nota' : 'texto';
        if (!text) errors.push(`Completa el ${typeLabel} de la pantalla ${screenIndex + 1}.`);
        if (text.length > maxLength) errors.push(`El ${typeLabel} de la pantalla ${screenIndex + 1} no puede pasar de ${maxLength} caracteres.`);
        continue;
      }
      const field = element;
      const fieldLabel = field.label.trim() || field.key || 'Campo sin nombre';
      const maxLabelLength = field.type === 'single-choice' || field.type === 'multiple-choice' ? 30 : 20;
      if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(field.key)) errors.push(`“${fieldLabel}”: usa una clave que empiece con letra y contenga sólo letras, números o guion bajo.`);
      if (keys.has(field.key)) errors.push(`La clave “${field.key}” está repetida; cada respuesta necesita una clave única.`);
      keys.add(field.key);
      if (!field.label.trim()) errors.push(`Completa la etiqueta del campo “${field.key}”.`);
      if (field.label.trim().length > maxLabelLength) errors.push(`La pregunta “${fieldLabel}” no puede pasar de ${maxLabelLength} caracteres para este tipo de respuesta.`);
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

interface ParsedFlowJson { value: Record<string, unknown> | null; errors: string[] }

function parseFlowJsonText(text: string): ParsedFlowJson {
  const errors: string[] = [];
  if (!text.trim()) return { value: null, errors: ['Pega o escribe el JSON completo del Flow.'] };
  if (new TextEncoder().encode(text).length > 1_000_000) return { value: null, errors: ['El JSON no puede superar 1 MB.'] };
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch (error) {
    const message = error instanceof Error ? error.message : '';
    const position = /position\s+(\d+)/i.exec(message)?.[1];
    if (position) {
      const beforeError = text.slice(0, Number(position));
      const line = beforeError.split('\n').length;
      const column = beforeError.length - beforeError.lastIndexOf('\n');
      errors.push(`JSON inválido cerca de la línea ${line}, columna ${column}.`);
    } else errors.push('El texto no es JSON válido. Revisa comas, comillas y llaves.');
    return { value: null, errors };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { value: null, errors: ['El JSON raíz debe ser un objeto.'] };
  const flow = parsed as Record<string, unknown>;
  if (typeof flow['version'] !== 'string' || !flow['version'].trim()) errors.push('Falta la versión de Flow JSON.');
  if (!Array.isArray(flow['screens']) || flow['screens'].length === 0) errors.push('Agrega por lo menos una pantalla en “screens”.');
  if (containsUnsupportedFlowEndpoint(flow)) errors.push('Este JSON usa intercambio de datos o endpoints, que Margarita todavía no admite.');
  if (Array.isArray(flow['screens'])) {
    const ids = new Set<string>();
    flow['screens'].forEach((rawScreen, index) => {
      if (!rawScreen || typeof rawScreen !== 'object' || Array.isArray(rawScreen)) { errors.push(`La pantalla ${index + 1} debe ser un objeto.`); return; }
      const screen = rawScreen as Record<string, unknown>;
      const id = screen['id'];
      if (typeof id !== 'string' || !/^[A-Za-z_]+$/.test(id)) errors.push(`El ID de la pantalla ${index + 1} sólo puede contener letras y guion bajo.`);
      else if (ids.has(id)) errors.push(`El ID de pantalla “${id}” está repetido.`);
      else ids.add(id);
      if (!screen['layout'] || typeof screen['layout'] !== 'object' || Array.isArray(screen['layout'])) errors.push(`La pantalla ${index + 1} necesita un objeto “layout”.`);
    });
  }
  return { value: errors.length ? null : flow, errors };
}

function containsUnsupportedFlowEndpoint(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsUnsupportedFlowEndpoint);
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (record['name'] === 'data_exchange' || 'endpoint_uri' in record || 'data_channel_uri' in record) return true;
  return Object.values(record).some(containsUnsupportedFlowEndpoint);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

@Component({
  selector: 'app-whatsapp-flow-builder',
  standalone: true,
  template: `
    <section class="builder" aria-labelledby="flow-builder-title">
      <header class="builder-head">
        <div><span class="builder-eyebrow">{{ editingFlowId() ? 'EDITAR BORRADOR' : 'CREADOR DE WHATSAPP FLOWS' }}</span><h3 id="flow-builder-title">{{ editingFlowId() ? 'Edita el Flow' : 'Crea un Flow para WhatsApp' }}</h3><p>Combina contenido y campos en cada pantalla. No necesitas conocer el formato de Meta.</p></div>
        <div class="builder-head-actions"><button type="button" class="builder-json-button" (click)="onJsonAction()">{{ editorMode() === 'visual' ? 'Ver JSON' : 'Copiar JSON' }}</button><button type="button" class="builder-reset" (click)="editingFlowId() ? cancelEdit() : resetBuilder()">{{ editingFlowId() ? 'Cancelar edición' : 'Nuevo Flow' }}</button></div>
      </header>
      <ol class="builder-steps" aria-label="Pasos para crear el Flow"><li><b>1</b> Diseña</li><li><b>2</b> Revisa</li><li><b>3</b> Crea borrador</li></ol>
      <div class="builder-mode-switch" role="group" aria-label="Modo de edición"><button type="button" [class.active]="editorMode() === 'visual'" [attr.aria-pressed]="editorMode() === 'visual'" (click)="setEditorMode('visual')">Diseño visual</button><button type="button" [class.active]="editorMode() === 'json'" [attr.aria-pressed]="editorMode() === 'json'" (click)="setEditorMode('json')">Editar JSON</button></div>
      @if (editorMode() === 'visual') {
      <details class="ai-assistant">
        <summary><span><strong>Ayúdame a diseñarlo con IA</strong><small>Describe el objetivo y recibe una propuesta editable</small></span><span class="ai-spark" aria-hidden="true">✦</span></summary>
        <div class="ai-assistant-body"><p>La IA propone pantallas y preguntas. Tú revisas todo y puedes agregar encabezados o instrucciones antes de crear el borrador. No incluyas datos reales de clientes.</p><label>¿Qué quieres que complete el cliente?<textarea rows="3" maxlength="3000" [disabled]="aiGenerating()" [value]="assistantPrompt()" (input)="setAssistantPrompt($event)" placeholder="Ejemplo: quiero recibir solicitudes de citas, con nombre, teléfono, servicio y horario preferido."></textarea></label><div class="ai-assistant-actions"><small>Usa el proveedor de IA configurado y puede consumir créditos.</small><button type="button" [disabled]="aiGenerating()" (click)="generateWithAi()">{{ aiGenerating() ? 'Preparando propuesta…' : 'Generar propuesta' }}</button></div>@if (aiError()) { <p class="save-error" role="alert">{{ aiError() }}</p> }@if (aiNotice()) { <p class="save-notice" role="status">{{ aiNotice() }}</p> }</div>
      </details>
      }
      <fieldset class="builder-inputs" [disabled]="aiGenerating() || jsonAiGenerating()">
      <div class="builder-meta">
        <label>Nombre del Flow<input maxlength="60" [value]="name()" (input)="setName($event)" placeholder="Solicitud de información" autocomplete="off"></label>
        <label>Categoría<select [value]="category()" (change)="setCategory($event)"><option value="SIGN_UP">Registro</option><option value="SIGN_IN">Inicio de sesión</option><option value="APPOINTMENT_BOOKING">Reservar cita</option><option value="LEAD_GENERATION">Captar prospectos</option><option value="CONTACT_US">Contacto</option><option value="CUSTOMER_SUPPORT">Atención al cliente</option><option value="SURVEY">Encuesta</option><option value="OTHER">Otro</option></select></label>
      </div>
      @if (editorMode() === 'visual') {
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
                @for (element of screen.elements; track element.id; let elementIndex = $index) {
                  <article class="field-editor element-editor">
                    <header><strong>{{ elementLabel(element, screen, elementIndex) }}</strong><div class="element-actions"><button type="button" [disabled]="elementIndex === 0" [attr.aria-label]="'Mover ' + elementLabel(element, screen, elementIndex) + ' arriba'" (click)="moveElement(screen.id, elementIndex, -1)">↑</button><button type="button" [disabled]="elementIndex === screen.elements.length - 1" [attr.aria-label]="'Mover ' + elementLabel(element, screen, elementIndex) + ' abajo'" (click)="moveElement(screen.id, elementIndex, 1)">↓</button><button type="button" class="remove-field" [attr.aria-label]="'Eliminar ' + elementLabel(element, screen, elementIndex)" (click)="removeElement(screen.id, element.id)">Eliminar</button></div></header>
                    @if (element.kind === 'text') {
                      <label>Tipo de contenido<select [value]="element.variant" (change)="updateTextVariant(screen.id, element.id, $event)"><option value="heading">Encabezado</option><option value="body">Texto explicativo</option><option value="caption">Nota breve</option></select></label>
                      <label>{{ element.variant === 'heading' ? 'Encabezado' : element.variant === 'caption' ? 'Nota' : 'Texto' }}<textarea rows="3" [attr.maxlength]="textMaxLength(element.variant)" [value]="element.text" (input)="updateText(screen.id, element.id, $event)" [placeholder]="textPlaceholder(element.variant)"></textarea><small>{{ element.text.length }} / {{ textMaxLength(element.variant) }}</small></label>
                      @if (element.variant !== 'heading') { <label class="markdown-toggle"><input type="checkbox" [checked]="element.markdown" (change)="updateMarkdown(screen.id, element.id, $event)"> Permitir formato básico y enlaces</label> }
                    } @else {
                      <div class="field-grid">
                        <label>Pregunta o etiqueta (máx. {{ fieldLabelMaxLength(element) }})<input [attr.maxlength]="fieldLabelMaxLength(element)" [value]="element.label" (input)="updateField(screen.id, element.id, 'label', $event)"><small>{{ element.label.length }} / {{ fieldLabelMaxLength(element) }} caracteres</small></label>
                        <label>Tipo<select [value]="element.type" (change)="updateFieldType(screen.id, element.id, $event)">@for (type of fieldTypes; track type.value) { <option [value]="type.value">{{ type.label }}</option> }</select></label>
                      </div>
                      @if (element.type.includes('choice')) { <label class="options-label">Opciones, una por línea<textarea rows="3" [value]="element.options.join('\n')" (input)="updateOptions(screen.id, element.id, $event)" placeholder="Ventas&#10;Soporte"></textarea></label> }
                      <div class="field-flags"><label><input type="checkbox" [checked]="element.required" (change)="updateFieldFlag(screen.id, element.id, 'required', $event)"> Obligatorio</label><label><input type="checkbox" [checked]="element.sensitive" (change)="updateFieldFlag(screen.id, element.id, 'sensitive', $event)"> Dato sensible</label></div>
                      @if (element.sensitive) { <small class="sensitive-help">Meta lo ocultará en el resumen que ve el cliente. Margarita conserva la respuesta cifrada dentro del mensaje.</small> }
                    }
                  </article>
                } @empty { <p class="builder-empty">Agrega contenido o un campo para empezar a diseñar la pantalla.</p> }
              </div>
              <div class="add-elements" role="group" aria-label="Agregar contenido a la pantalla"><button type="button" class="add-field" [disabled]="fieldCount(screen) >= 10 || screen.elements.length >= 48" (click)="addField(screen.id)">＋ Campo</button><button type="button" class="add-field" [disabled]="screen.elements.length >= 48" (click)="addTextBlock(screen.id, 'heading')">＋ Encabezado</button><button type="button" class="add-field" [disabled]="screen.elements.length >= 48" (click)="addTextBlock(screen.id, 'body')">＋ Texto</button><button type="button" class="add-field" [disabled]="screen.elements.length >= 48" (click)="addTextBlock(screen.id, 'caption')">＋ Nota</button></div>
              <div class="screen-editor-foot"><label>Texto del botón<input maxlength="30" [value]="screen.buttonLabel" (input)="updateScreen(screen.id, 'buttonLabel', $event)"></label></div>
            </div>
          }
          <aside class="flow-preview" aria-label="Simulación del Flow">
            <div class="preview-heading"><span>PRUEBA EL RECORRIDO</span><small>Solo vista previa</small></div>
            <p class="preview-disclaimer">Prueba las respuestas y avanza como lo haría el cliente. Nada se envía ni se guarda.</p>
            @if (previewScreen(); as screen) {
              <div class="phone-preview"><div class="phone-top"><span>WhatsApp</span><span>⋮</span></div><div class="phone-content"><span class="preview-business">Tu negocio</span><h4>{{ screen.title || 'Título de pantalla' }}</h4>@for (element of screen.elements; track element.id) { @if (element.kind === 'text') { @if (element.variant === 'heading') { <strong class="preview-text-heading">{{ element.text || 'Encabezado' }}</strong> } @else if (element.variant === 'caption') { <small class="preview-text-caption">{{ element.text || 'Nota breve' }}</small> } @else { <p class="preview-text-body">{{ element.text || 'Texto explicativo' }}</p> } } @else { <div class="preview-field"><label>{{ element.label || 'Etiqueta del campo' }}@if (element.required) { <b>*</b> }</label>
                @if (element.type === 'single-choice' || element.type === 'multiple-choice') { @for (option of element.options; track $index) { <label class="preview-choice"><input [type]="element.type === 'multiple-choice' ? 'checkbox' : 'radio'" [name]="'preview-' + element.key" [checked]="previewChoiceSelected(element.key, option)" (change)="setPreviewChoice(element.key, option, $event)"><span>{{ option || 'Opción' }}</span></label> } }
                @else if (element.type === 'textarea') { <textarea class="preview-control" [required]="element.required" [value]="previewValue(element.key)" (input)="setPreviewValue(element.key, $event)" placeholder="Escribe una respuesta…"></textarea> }
                @else { <input class="preview-control" [type]="previewInputType(element.type)" [required]="element.required" [value]="previewValue(element.key)" (input)="setPreviewValue(element.key, $event)" [placeholder]="element.type === 'email' ? 'nombre@ejemplo.com' : element.type === 'phone' ? 'Tu teléfono' : 'Tu respuesta'"> }
              </div> } }<button class="preview-submit" type="button" (click)="advancePreview()">{{ previewScreenIndex() === screens().length - 1 ? screen.buttonLabel || 'Finalizar' : screen.buttonLabel || 'Continuar' }}</button></div></div>
              @if (previewError()) { <p class="preview-error" role="alert">{{ previewError() }}</p> }
              @if (previewComplete()) { <p class="preview-complete" role="status">Recorrido de prueba completado.</p> }
              <div class="preview-controls"><small>Pantalla {{ previewScreenIndex() + 1 }} de {{ screens().length }}</small><div>@if (previewScreenIndex() > 0) { <button type="button" class="preview-back" (click)="previousPreview()">Anterior</button> }<button type="button" class="preview-restart" (click)="restartPreview()">Reiniciar</button></div></div>
            }
          </aside>
      </div>
      } @else {
        <section class="flow-json-workspace" aria-labelledby="flow-json-editor-title">
          <header><div><span class="builder-eyebrow">MODO AVANZADO</span><h4 id="flow-json-editor-title">Edita el JSON del Flow</h4><p>Se conserva el documento completo, incluso propiedades que el editor visual no conoce. Al guardar se crea o actualiza un borrador; no se publica.</p></div><button type="button" class="builder-reset" (click)="openJsonFilePicker()">Importar archivo</button><input #jsonFileInput type="file" accept="application/json,.json" hidden (change)="readJsonFile($event)"></header>
          <label for="flow-json-source">JSON completo</label>
          <textarea id="flow-json-source" class="flow-json-editor" spellcheck="false" autocapitalize="off" autocomplete="off" [value]="rawFlowJsonText()" (input)="setRawFlowJson($event)" aria-describedby="flow-json-help"></textarea>
          <div class="flow-json-toolbar"><small id="flow-json-help">Pega JSON compatible con WhatsApp Flows. La validación local revisa estructura básica; Meta valida el esquema completo al guardar.</small><button type="button" class="builder-reset" (click)="formatRawJson()" [disabled]="!parsedRawFlowJson().value">Dar formato</button></div>
          <section class="json-ai-assistant" aria-labelledby="flow-json-ai-title"><div><strong id="flow-json-ai-title">Pide a la IA una revisión o un cambio</strong><p>La IA conoce las reglas de Margarita y propondrá el JSON completo. Nada se aplica hasta que lo revises y aceptes.</p></div><label for="flow-json-ai-instruction">¿Qué quieres cambiar o entender?<textarea id="flow-json-ai-instruction" rows="2" maxlength="3000" [value]="jsonAiInstruction()" (input)="setJsonAiInstruction($event)" placeholder="Ejemplo: agrega una pantalla final de confirmación y conserva los datos capturados."></textarea></label><div class="json-ai-actions"><small>Usa el proveedor configurado y puede consumir créditos.</small><button type="button" [disabled]="jsonAiGenerating() || !parsedRawFlowJson().value" (click)="requestJsonAiHelp()">{{ jsonAiGenerating() ? 'Revisando JSON…' : 'Proponer cambio con IA' }}</button></div>@if (jsonAiError()) { <p class="save-error" role="alert">{{ jsonAiError() }}</p> }@if (jsonAiSuggestion(); as suggestion) { <article class="json-ai-proposal"><strong>Propuesta de IA</strong><p>{{ suggestion.summary }}</p><details><summary>Revisar JSON propuesto</summary><pre>{{ suggestion.text }}</pre></details><div><button type="button" class="json-ai-apply" (click)="applyJsonAiSuggestion()">Aplicar propuesta</button><button type="button" class="builder-reset" (click)="discardJsonAiSuggestion()">Descartar</button></div></article> }</section>
        </section>
      }
      </fieldset>
      @if (validationErrors().length) { <section class="validation-box" aria-live="polite"><strong>Revisa estos puntos antes de guardar</strong><ul>@for (issue of validationErrors(); track issue) { <li>{{ issue }}</li> }</ul></section> }
      @if (saveError()) { <p class="save-error" role="alert">{{ saveError() }}</p> }
      @if (saveNotice()) { <p class="save-notice" role="status">{{ saveNotice() }}</p> }
      @if (unsupportedDraft()) { <p class="save-notice" role="status">Este borrador usa componentes avanzados. Está abierto en modo JSON para conservarlo completo.</p> }
      <footer class="builder-actions"><p>{{ editorMode() === 'json' ? 'El JSON se conserva al guardar. Meta revisa el esquema completo; la publicación sigue siendo un paso separado.' : editingFlowId() ? 'Los cambios se guardan en el borrador de Meta. La publicación sigue siendo un paso separado.' : 'Esto crea un borrador en Meta. La publicación y sus requisitos se revisan después.' }}</p><button type="button" [disabled]="saving() || validationErrors().length > 0" (click)="createDraft()">{{ saving() ? 'Guardando…' : editingFlowId() ? 'Guardar cambios' : 'Crear borrador en Meta' }}</button></footer>
      <dialog #jsonDialog class="json-dialog" aria-labelledby="flow-json-title" (click)="onJsonDialogClick($event)" (close)="jsonCopied.set(false)">
        <header><div><span class="builder-eyebrow">VISTA PREVIA</span><h3 id="flow-json-title">JSON actual del Flow</h3><p>Se actualiza mientras editas. Abrir esta vista no guarda ni publica cambios.</p></div><button type="button" class="builder-reset" (click)="closeJsonPreview()" aria-label="Cerrar vista JSON">Cerrar</button></header>
        @if (jsonCopyError()) { <p class="save-error" role="alert">{{ jsonCopyError() }}</p> }
        <pre><code>{{ flowJsonPreview() }}</code></pre>
        <footer><span>{{ validationErrors().length ? 'Puedes copiarlo, pero hay campos pendientes de corregir.' : 'El contenido visual no muestra errores de validación.' }}</span><button type="button" class="json-copy-button" (click)="copyJson()">{{ jsonCopied() ? 'Copiado' : 'Copiar JSON' }}</button></footer>
      </dialog>
    </section>
  `,
  styles: [`
    :host{display:block}.builder-inputs{display:grid;gap:15px;min-width:0;margin:0;padding:0;border:0}.builder{display:grid;gap:15px;margin-top:14px;padding:17px;border:1px solid #dce8df;border-radius:12px;background:#fff}.builder-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}.builder-eyebrow{color:#a27b2e;font-size:var(--fs10);font-weight:750;letter-spacing:.1em}.builder-head h3{margin:4px 0;color:#204438;font-family:Georgia,serif;font-size:var(--fs20)}.builder-head p{margin:0;color:#708078;font-size:var(--fs12)}.builder button{font:inherit;cursor:pointer}.builder button:disabled{opacity:.55;cursor:not-allowed}.builder-reset,.remove-screen,.remove-field{padding:7px 9px;border:1px solid #dfe8e2;border-radius:7px;color:#566d60;background:#f8faf8;font-size:var(--fs11)}.builder-meta{display:grid;grid-template-columns:2fr 1fr;gap:12px}.builder label{display:grid;gap:5px;color:#52675b;font-size:var(--fs11);font-weight:650}.builder :is(input:not([type=checkbox]),select,textarea){width:100%;min-width:0;padding:9px 10px;border:1px solid #d7e2da;border-radius:7px;color:#354c40;background:#fff;font:inherit;font-size:var(--fs12)}.builder :is(input,select,textarea):focus-visible{outline:3px solid #f0d9a5;outline-offset:1px;border-color:#ad873b}.builder-workspace{display:grid;grid-template-columns:180px minmax(260px,1fr) minmax(190px,.72fr);gap:13px;align-items:start}.screen-nav,.screen-editor,.flow-preview{min-width:0;padding:12px;border:1px solid #e2eae4;border-radius:9px;background:#fafcfb}.screen-nav{display:grid;gap:7px}.screen-nav-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;color:#3e5a4a;font-size:var(--fs12)}.screen-nav-head span{color:#78867f;font-size:var(--fs10)}.screen-nav-item{display:flex;align-items:center;gap:8px;min-height:36px;padding:6px;border:1px solid transparent;border-radius:7px;text-align:left;color:#607268;background:transparent;font-size:var(--fs11)}.screen-nav-item span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.screen-nav-item.selected{border-color:#cfdfd3;color:#286448;background:#edf6ef;font-weight:700}.screen-index{display:grid;width:22px;height:22px;flex:none;place-items:center;border-radius:50%;background:#e7eee8;color:#52675a;font-size:var(--fs10)}.screen-add,.add-field{justify-self:start;padding:7px 9px;border:1px solid #d6e5d9;border-radius:7px;color:#286448;background:#f1f8f2;font-size:var(--fs11);font-weight:700}.screen-editor{display:grid;gap:12px}.screen-editor-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.screen-editor-head small{color:#a27b2e;font-size:var(--fs9);font-weight:700;letter-spacing:.08em}.screen-editor-head h4{margin:3px 0;color:#365644;font-size:var(--fs14)}.builder-label{max-width:420px}.field-list{display:grid;gap:9px}.field-editor{display:grid;gap:10px;padding:11px;border:1px solid #e4ebe5;border-radius:8px;background:#fff}.field-editor>header{display:flex;align-items:center;justify-content:space-between;color:#4e6457;font-size:var(--fs11)}.field-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}.field-grid label:first-child{grid-column:1/-1}.field-grid small{color:#87938b;font-size:var(--fs9);font-weight:450}.options-label textarea{resize:vertical}.field-flags{display:flex;flex-wrap:wrap;gap:14px}.field-flags label{display:flex;align-items:center;gap:5px;font-size:var(--fs10)}.field-flags input{accent-color:#2b7652}.sensitive-help{color:#8a6a2c;font-size:var(--fs10);line-height:1.45}.screen-editor-foot{display:flex;align-items:end;justify-content:space-between;gap:10px}.screen-editor-foot label{max-width:230px}.builder-empty{margin:0;padding:12px;border:1px dashed #d8e3da;border-radius:7px;color:#77867c;font-size:var(--fs11)}.flow-preview{display:grid;gap:8px}.phone-preview{overflow:hidden;min-height:300px;border:5px solid #233b32;border-radius:18px;background:#f4f6f4;box-shadow:0 3px 8px #203b2a12}.phone-top{display:flex;justify-content:space-between;padding:9px 10px;color:#fff;background:#17674d;font-size:var(--fs11);font-weight:700}.phone-content h4{margin:0;color:#28483a;font-size:var(--fs15)}.preview-field{display:grid;gap:5px}.preview-input,.preview-option{min-height:32px;padding:8px;border:1px solid #d7e0d9;border-radius:6px;color:#849189;background:#fff;font-size:var(--fs10)}.preview-option{display:flex;align-items:center;gap:7px}.preview-submit{margin-top:4px;padding:9px;border-radius:7px;text-align:center;color:#fff;background:#217653;font-size:var(--fs10);font-weight:700}.validation-box,.save-error{padding:10px 12px;border:1px solid #edcfcb;border-radius:8px;color:#853e35;background:#fff3f1;font-size:var(--fs11)}.validation-box strong{display:block}.validation-box ul{display:grid;gap:4px;margin:6px 0 0;padding-left:18px}.save-notice{padding:9px 11px;border-radius:8px;color:#286448;background:#edf7ef;font-size:var(--fs11)}.builder-actions{display:flex;align-items:center;justify-content:space-between;gap:14px;padding-top:12px;border-top:1px solid #e7eee9}.builder-actions p{margin:0;color:#718078;font-size:var(--fs10);line-height:1.45}.builder-actions button{min-height:36px;padding:0 13px;border:0;border-radius:8px;color:#fff;background:#19634d;font-size:var(--fs11);font-weight:700}.builder-actions button:hover:not(:disabled){filter:brightness(.95)}

    .builder-steps{display:flex;gap:18px;margin:0;padding:10px 12px;border-radius:8px;background:#f5f8f5;list-style:none;color:#627368;font-size:var(--fs11)}.builder-steps li{display:flex;align-items:center;gap:6px}.builder-steps b{display:grid;width:20px;height:20px;place-items:center;border-radius:50%;background:#e3ece5;color:#32664f}.ai-assistant{border:1px solid #d8e7dc;border-radius:10px;background:#f7fbf8}.ai-assistant summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px;cursor:pointer;list-style:none}.ai-assistant summary::-webkit-details-marker{display:none}.ai-assistant summary>span:first-child{display:grid;gap:3px}.ai-assistant summary strong{color:#285641;font-size:var(--fs13)}.ai-assistant summary small,.ai-assistant-body>p,.ai-assistant-actions small{color:#718078;font-size:var(--fs11);line-height:1.5}.ai-spark{color:#a77d29;font-size:var(--fs20)}.ai-assistant-body{display:grid;gap:10px;padding:0 13px 13px}.ai-assistant-body>p{margin:0}.ai-assistant-body textarea{resize:vertical}.ai-assistant-actions{display:flex;align-items:center;justify-content:space-between;gap:12px}.ai-assistant-actions button{min-height:36px;padding:0 12px;border:0;border-radius:7px;color:#fff;background:#19634d;font-weight:700}.ai-assistant-actions button:disabled{opacity:.6}
    @media(max-width:950px){.builder-workspace{grid-template-columns:160px minmax(0,1fr)}.flow-preview{grid-column:1/-1}.phone-preview{max-width:340px;min-height:240px;margin:auto;width:100%}.builder-actions{align-items:flex-start;flex-direction:column}.builder-actions button{width:100%}}
    @media(max-width:620px){.builder{padding:12px}.builder-head{display:grid}.builder-reset{justify-self:start}.builder-steps{justify-content:space-between;gap:6px;padding-inline:8px}.ai-assistant-actions{align-items:flex-start;flex-direction:column}.ai-assistant-actions button{width:100%}.builder-meta,.builder-workspace{grid-template-columns:1fr}.screen-nav{grid-template-columns:1fr 1fr}.screen-nav-head,.screen-add{grid-column:1/-1}.screen-nav-item{min-width:0}.field-grid{grid-template-columns:1fr}.field-grid label:first-child{grid-column:auto}.screen-editor-foot{align-items:stretch;flex-direction:column}.screen-editor-foot label{max-width:none}.flow-preview{grid-column:auto}.builder-actions p{font-size:var(--fs11)}}

    @media(prefers-reduced-motion:reduce){.builder *{scroll-behavior:auto!important;transition:none!important}}
    `, `
    .preview-disclaimer{margin:0;color:#718078;font-size:var(--fs10);line-height:1.45}.phone-content{display:grid;gap:9px;padding:13px}.preview-field>label:first-child{display:block;color:#56685e;font-size:var(--fs10);line-height:1.35}.preview-field>label:first-child b{color:#a14d38}.preview-control,.preview-choice{min-height:34px;padding:8px;border:1px solid #d7e0d9;border-radius:6px;color:#52675c;background:#fff;font:inherit;font-size:var(--fs10)}.preview-control{width:100%;resize:vertical}.builder .preview-choice{display:flex;align-items:center;gap:7px;cursor:pointer}.preview-choice input{accent-color:#287452}.preview-text-heading{color:#315943;font-size:var(--fs12)}.preview-text-body{margin:0;color:#596b60;font-size:var(--fs10);line-height:1.45}.preview-text-caption{color:#7a877f;font-size:var(--fs9)}.preview-submit{width:100%;margin-top:2px;padding:9px;border:0;border-radius:7px;text-align:center;color:#fff;background:#217653;font-size:var(--fs10);font-weight:700}.preview-controls{display:flex;align-items:center;justify-content:space-between;gap:8px}.preview-controls small{color:#738078;font-size:var(--fs10)}.preview-controls>div{display:flex;gap:6px}.preview-controls button{padding:6px 8px;border:1px solid #d6e5d9;border-radius:6px;color:#286448;background:#f1f8f2;font-size:var(--fs10);font-weight:650}.preview-error,.preview-complete{margin:0;padding:8px;border-radius:7px;color:#854a37;background:#fff0e9;font-size:var(--fs10);line-height:1.4}.preview-complete{color:#276448;background:#edf7ef}
    `, `
    .builder-mode-switch{display:flex;gap:4px;width:max-content;max-width:100%;padding:4px;border:1px solid #dfe8e2;border-radius:10px;background:#f3f7f4}.builder-mode-switch button{min-height:36px;padding:0 13px;border:0;border-radius:7px;color:#627368;background:transparent;font-size:var(--fs11);font-weight:650}.builder-mode-switch button.active{color:#fff;background:#23634b;box-shadow:0 2px 5px #163c2926}.flow-json-workspace{display:grid;gap:12px;min-width:0;padding:15px;border:1px solid #dfe8e2;border-radius:10px;background:#fafcfb}.flow-json-workspace>header{display:flex;align-items:center;justify-content:space-between;gap:12px}.flow-json-workspace>header h4{margin:3px 0;color:#315340;font-size:var(--fs15)}.flow-json-workspace>header p,.flow-json-toolbar small{margin:3px 0 0;color:#718078;font-size:var(--fs11);line-height:1.5}.flow-json-workspace>label{color:#52675b;font-size:var(--fs11);font-weight:700}.builder .flow-json-editor{min-height:340px;max-height:65vh;resize:vertical;tab-size:2;white-space:pre;overflow:auto;color:#e5eee8;background:#18251f;border-color:#304139;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:var(--fs12);line-height:1.55}.flow-json-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px}.flow-json-toolbar small{margin:0}.json-ai-assistant{display:grid;gap:10px;padding:13px;border:1px solid #dbe8de;border-radius:9px;background:#f3f8f4}.json-ai-assistant>div strong,.json-ai-proposal>strong{color:#285641;font-size:var(--fs13)}.json-ai-assistant>div p,.json-ai-actions small,.json-ai-proposal>p{margin:4px 0 0;color:#718078;font-size:var(--fs11);line-height:1.5}.json-ai-assistant textarea{resize:vertical}.json-ai-actions{display:flex;align-items:center;justify-content:space-between;gap:12px}.json-ai-actions button,.json-ai-apply{min-height:36px;padding:0 12px;border:0;border-radius:7px;color:#fff;background:#19634d;font:inherit;font-size:var(--fs11);font-weight:700}.json-ai-proposal{display:grid;gap:9px;padding:12px;border:1px solid #d3e4d7;border-radius:8px;background:#fff}.json-ai-proposal details{min-width:0}.json-ai-proposal summary{color:#365e4b;font-size:var(--fs11);font-weight:650;cursor:pointer}.json-ai-proposal pre{max-height:280px;overflow:auto;padding:10px;border-radius:7px;color:#e5eee8;background:#18251f;font:var(--fs10)/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.json-ai-proposal>div{display:flex;flex-wrap:wrap;gap:8px}
    html.dark .flow-json-workspace,html[data-theme="dark"] .flow-json-workspace{border-color:#304139;background:#111c17}html.dark .flow-json-workspace>header h4,html[data-theme="dark"] .flow-json-workspace>header h4{color:#d2e5d6}html.dark .flow-json-workspace>header p,html.dark .flow-json-toolbar small,html.dark .json-ai-assistant>div p,html.dark .json-ai-actions small,html[data-theme="dark"] .flow-json-workspace>header p,html[data-theme="dark"] .flow-json-toolbar small,html[data-theme="dark"] .json-ai-assistant>div p,html[data-theme="dark"] .json-ai-actions small{color:#a7b7ab}html.dark .json-ai-assistant,html[data-theme="dark"] .json-ai-assistant{border-color:#304139;background:#17241c}html.dark .json-ai-assistant>div strong,html.dark .json-ai-proposal>strong,html[data-theme="dark"] .json-ai-assistant>div strong,html[data-theme="dark"] .json-ai-proposal>strong{color:#c5ebcf}html.dark .json-ai-proposal,html[data-theme="dark"] .json-ai-proposal{border-color:#304139;background:#17241c}html.dark .json-ai-proposal summary,html[data-theme="dark"] .json-ai-proposal summary{color:#c5ebcf}html.dark .builder-mode-switch,html[data-theme="dark"] .builder-mode-switch{border-color:#304139;background:#17241c}html.dark .builder-mode-switch button,html[data-theme="dark"] .builder-mode-switch button{color:#bdcbbf}
    @media(max-width:620px){.builder-mode-switch{width:100%}.builder-mode-switch button{flex:1;padding:0 8px}.flow-json-workspace>header{align-items:flex-start;flex-direction:column}.flow-json-workspace>header button{width:100%}.flow-json-toolbar,.json-ai-actions{align-items:stretch;flex-direction:column}.flow-json-toolbar button,.json-ai-actions button{width:100%}}
    @media(prefers-reduced-motion:reduce){.builder-mode-switch button{transition:none}}
    `],
})
export class WhatsAppFlowBuilderComponent {
  @ViewChild('jsonDialog') private jsonDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('jsonFileInput') private jsonFileInput?: ElementRef<HTMLInputElement>;
  readonly saved = output<'created' | 'updated'>();
  readonly draft = input<EditableWhatsAppFlow | null>(null);
  readonly accountId = input<string | null>(null);
  readonly cancelEditing = output<void>();
  protected readonly editingFlowId = signal('');
  protected readonly editorMode = signal<'visual' | 'json'>('visual');
  protected readonly rawFlowJsonText = signal(JSON.stringify(toFlowJson(sampleScreens()), null, 2));
  protected readonly parsedRawFlowJson = computed(() => parseFlowJsonText(this.rawFlowJsonText()));
  protected readonly jsonAiInstruction = signal('');
  protected readonly jsonAiGenerating = signal(false);
  protected readonly jsonAiError = signal('');
  protected readonly jsonAiSuggestion = signal<{ summary: string; text: string } | null>(null);
  protected readonly unsupportedDraft = signal(false);
  protected readonly name = signal('Solicitud de información');
  protected readonly category = signal('LEAD_GENERATION');
  protected readonly screens = signal(sampleScreens());
  protected readonly activeScreenIndex = signal(0);
  protected readonly previewScreenIndex = signal(0);
  protected readonly previewValues = signal<Record<string, string | string[]>>({});
  protected readonly previewError = signal('');
  protected readonly previewComplete = signal(false);
  protected readonly assistantPrompt = signal('');
  protected readonly aiGenerating = signal(false);
  protected readonly aiError = signal('');
  protected readonly aiNotice = signal('');
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');
  protected readonly saveNotice = signal('');
  protected readonly jsonCopied = signal(false);
  protected readonly flowJsonPreview = computed(() => this.editorMode() === 'json' ? this.rawFlowJsonText() : JSON.stringify(toFlowJson(this.screens()), null, 2));
  protected readonly jsonCopyError = signal('');
  protected readonly activeScreen = computed(() => this.screens()[this.activeScreenIndex()] ?? null);
  protected readonly previewScreen = computed(() => this.screens()[this.previewScreenIndex()] ?? this.screens()[0] ?? null);
  protected readonly validationErrors = computed(() => {
    const errors: string[] = [];
    if (!this.name().trim()) errors.push('Escribe el nombre del Flow.');
    if (this.name().trim().length > 60) errors.push('El nombre no puede pasar de 60 caracteres.');
    if (this.editorMode() === 'json') errors.push(...this.parsedRawFlowJson().errors);
    else errors.push(...validateScreens(this.screens()));
    return errors;
  });
  protected readonly fieldTypes = Object.entries(FIELD_TYPE_LABELS).map(([value, label]) => ({ value, label }));
  private nextFieldId = 4;
  private nextTextId = 3;
  private nextScreenId = 2;
  private loadedDraftId = '';

  constructor() {
    effect(() => {
      const draft = this.draft();
      if (!draft) { this.loadedDraftId = ''; return; }
      if (draft.id === this.loadedDraftId) return;
      this.loadedDraftId = draft.id;
      this.unsupportedDraft.set(false);
      const parsed = parseEditableFlow(draft);
      this.editingFlowId.set(draft.id);
      this.name.set(draft.name);
      this.rawFlowJsonText.set(JSON.stringify(draft.flowJson, null, 2));
      this.jsonAiSuggestion.set(null);
      this.jsonAiError.set('');
      if (!parsed || stableJson(toFlowJson(parsed.screens)) !== stableJson(draft.flowJson)) {
        this.editorMode.set('json');
        this.unsupportedDraft.set(true);
        this.saveError.set('');
        this.saveNotice.set('Este borrador contiene componentes o propiedades avanzadas. Se conserva completo en modo JSON para que puedas revisarlo y guardarlo sin perder contenido.');
        return;
      }
      this.editorMode.set('visual');
      this.category.set(parsed.category);
      this.screens.set(parsed.screens);
      this.activeScreenIndex.set(0);
      this.restartPreview();
      this.nextScreenId = parsed.screens.length + 1;
      this.nextFieldId = parsed.screens.reduce((total, screen) => total + fieldsIn(screen).length, 0) + 1;
      this.nextTextId = parsed.screens.reduce((total, screen) => total + screen.elements.filter((element) => element.kind === 'text').length, 0) + 1;
      this.saveError.set('');
      this.saveNotice.set('Estás editando un borrador. Los publicados no se modifican desde este editor.');
    });
  }

  protected setName(event: Event): void { this.name.set((event.target as HTMLInputElement).value); }
  protected openJsonPreview(): void { this.jsonCopied.set(false); this.jsonCopyError.set(''); this.jsonDialog?.nativeElement.showModal(); }
  protected onJsonAction(): void { if (this.editorMode() === 'visual') this.openJsonPreview(); else void this.copyJson(); }
  protected setEditorMode(mode: 'visual' | 'json'): void {
    this.saveError.set('');
    if (mode === this.editorMode()) return;
    if (mode === 'json') {
      this.rawFlowJsonText.set(JSON.stringify(toFlowJson(this.screens()), null, 2));
      this.unsupportedDraft.set(false);
      this.editorMode.set('json');
      return;
    }
    const parsedJson = this.parsedRawFlowJson();
    if (!parsedJson.value) { this.saveError.set(parsedJson.errors[0] || 'Corrige el JSON antes de abrir el diseño visual.'); return; }
    const editable = parseEditableFlow({ id: this.editingFlowId(), name: this.name(), categories: [this.category()], flowJson: parsedJson.value });
    if (!editable || stableJson(toFlowJson(editable.screens)) !== stableJson(parsedJson.value)) {
      this.saveError.set('Este Flow usa propiedades o componentes que el diseño visual no puede conservar. Sigue editándolo en modo JSON.');
      return;
    }
    this.category.set(editable.category);
    this.screens.set(editable.screens);
    this.activeScreenIndex.set(0);
    this.restartPreview();
    this.unsupportedDraft.set(false);
    this.editorMode.set('visual');
  }
  protected setRawFlowJson(event: Event): void {
    this.rawFlowJsonText.set((event.target as HTMLTextAreaElement).value);
    this.jsonAiSuggestion.set(null); this.jsonAiError.set(''); this.saveError.set('');
  }
  protected openJsonFilePicker(): void { this.jsonFileInput?.nativeElement.click(); }
  protected async readJsonFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error('El archivo JSON no puede superar 1 MB.');
      const text = await file.text();
      this.rawFlowJsonText.set(text); this.jsonAiSuggestion.set(null); this.jsonAiError.set(''); this.saveError.set('');
    } catch (reason) { this.saveError.set(reason instanceof Error ? reason.message : 'No se pudo leer el archivo JSON.'); }
    finally { input.value = ''; }
  }
  protected formatRawJson(): void {
    const parsed = this.parsedRawFlowJson().value;
    if (parsed) { this.rawFlowJsonText.set(JSON.stringify(parsed, null, 2)); this.saveError.set(''); }
  }
  protected setJsonAiInstruction(event: Event): void { this.jsonAiInstruction.set((event.target as HTMLTextAreaElement).value); this.jsonAiError.set(''); this.jsonAiSuggestion.set(null); }
  protected async requestJsonAiHelp(): Promise<void> {
    const parsed = this.parsedRawFlowJson();
    if (!parsed.value) { this.jsonAiError.set(parsed.errors[0] || 'Corrige el JSON antes de pedir una propuesta.'); return; }
    const instruction = this.jsonAiInstruction().trim();
    if (instruction.length < 5) { this.jsonAiError.set('Describe el cambio o la duda con al menos 5 caracteres.'); return; }
    this.jsonAiGenerating.set(true); this.jsonAiError.set(''); this.jsonAiSuggestion.set(null);
    try {
      const response = await fetch(this.accountScopedUrl('/admin/whatsapp/flows/assist-json'), {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction, flowJson: parsed.value }),
      });
      const result = await response.json() as { summary?: string; flowJson?: Record<string, unknown>; error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo preparar la propuesta.');
      if (!result.flowJson || typeof result.flowJson !== 'object' || Array.isArray(result.flowJson)) throw new Error('La IA no devolvió un Flow JSON válido.');
      const candidate = JSON.stringify(result.flowJson, null, 2);
      const candidateValidation = parseFlowJsonText(candidate);
      if (!candidateValidation.value) throw new Error(candidateValidation.errors[0] || 'La propuesta no pasó la validación local.');
      this.jsonAiSuggestion.set({ summary: result.summary || 'Revisa los cambios propuestos antes de aplicarlos.', text: candidate });
    } catch (reason) { this.jsonAiError.set(reason instanceof Error ? reason.message : 'No se pudo preparar la propuesta.'); }
    finally { this.jsonAiGenerating.set(false); }
  }
  protected applyJsonAiSuggestion(): void {
    const suggestion = this.jsonAiSuggestion();
    if (!suggestion) return;
    this.rawFlowJsonText.set(suggestion.text); this.jsonAiSuggestion.set(null); this.jsonAiError.set(''); this.saveError.set('');
  }
  protected discardJsonAiSuggestion(): void { this.jsonAiSuggestion.set(null); }
  protected closeJsonPreview(): void { this.jsonDialog?.nativeElement.close(); }
  protected onJsonDialogClick(event: MouseEvent): void { if (event.target === this.jsonDialog?.nativeElement) this.closeJsonPreview(); }
  protected async copyJson(): Promise<void> {
    const value = this.flowJsonPreview();
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const textarea = document.createElement('textarea');
        textarea.value = value; textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed'; textarea.style.opacity = '0';
        document.body.appendChild(textarea); textarea.select();
        const copied = document.execCommand('copy'); textarea.remove();
        if (!copied) throw new Error('No se pudo acceder al portapapeles.');
      }
      this.jsonCopied.set(true); this.jsonCopyError.set('');
    } catch { this.jsonCopyError.set('No se pudo copiar automáticamente. Selecciona el JSON y cópialo manualmente.'); }
  }
  protected setCategory(event: Event): void { this.category.set((event.target as HTMLSelectElement).value); }
  protected setAssistantPrompt(event: Event): void { this.assistantPrompt.set((event.target as HTMLTextAreaElement).value); this.aiError.set(''); this.aiNotice.set(''); }
  protected selectScreen(index: number): void { this.activeScreenIndex.set(index); }
  protected previewValue(key: string): string { const value = this.previewValues()[key]; return typeof value === 'string' ? value : ''; }
  protected previewInputType(type: FlowFieldType): string { return type === 'email' ? 'email' : type === 'phone' ? 'tel' : 'text'; }
  protected previewChoiceSelected(key: string, option: string): boolean { const value = this.previewValues()[key]; return Array.isArray(value) ? value.includes(option) : value === option; }
  protected setPreviewValue(key: string, event: Event): void { this.previewValues.update((values) => ({ ...values, [key]: (event.target as HTMLInputElement | HTMLTextAreaElement).value })); this.previewError.set(''); this.previewComplete.set(false); }
  protected setPreviewChoice(key: string, option: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.previewValues.update((values) => {
      if (input.type === 'radio') return { ...values, [key]: option };
      const current = Array.isArray(values[key]) ? values[key] as string[] : [];
      return { ...values, [key]: input.checked ? [...current.filter((item) => item !== option), option] : current.filter((item) => item !== option) };
    });
    this.previewError.set(''); this.previewComplete.set(false);
  }
  protected advancePreview(): void {
    const screen = this.previewScreen();
    if (!screen) return;
    const missing = fieldsIn(screen).filter((field) => field.required).filter((field) => {
      const value = this.previewValues()[field.key];
      return Array.isArray(value) ? value.length === 0 : !value?.trim();
    });
    if (missing.length) { this.previewError.set(`Completa: ${missing.map((field) => field.label || 'campo obligatorio').join(', ')}.`); return; }
    this.previewError.set('');
    if (this.previewScreenIndex() < this.screens().length - 1) this.previewScreenIndex.update((index) => index + 1);
    else this.previewComplete.set(true);
  }
  protected previousPreview(): void { this.previewScreenIndex.update((index) => Math.max(0, index - 1)); this.previewError.set(''); this.previewComplete.set(false); }
  protected restartPreview(): void { this.previewScreenIndex.set(0); this.previewValues.set({}); this.previewError.set(''); this.previewComplete.set(false); }
  protected fieldCount(screen: BuilderScreen): number { return fieldsIn(screen).length; }
  protected fieldLabelMaxLength(field: BuilderField): number {
    return field.type === 'single-choice' || field.type === 'multiple-choice' ? 30 : 20;
  }
  protected fieldIndexAt(screen: BuilderScreen, elementIndex: number): number {
    return screen.elements.slice(0, elementIndex + 1).filter(isBuilderField).length;
  }
  protected textVariantLabel(variant: FlowTextVariant): string {
    return variant === 'heading' ? 'Encabezado' : variant === 'caption' ? 'Nota' : 'Texto explicativo';
  }
  protected elementLabel(element: BuilderElement, screen: BuilderScreen, elementIndex: number): string {
    if (element.kind === 'text') return this.textVariantLabel(element.variant).toLocaleLowerCase('es-MX');
    const index = this.fieldIndexAt(screen, elementIndex);
    return `Campo ${index}: ${element.label || 'sin etiqueta'}`;
  }
  protected textMaxLength(variant: FlowTextVariant): number { return variant === 'heading' ? 80 : variant === 'caption' ? 409 : 4096; }
  protected textPlaceholder(variant: FlowTextVariant): string {
    return variant === 'heading' ? 'Ej. Agenda tu visita' : variant === 'caption' ? 'Ej. Te contactaremos para confirmar' : 'Explica al cliente qué debe hacer o qué ocurrirá';
  }
  protected updateScreen(id: string, key: 'title' | 'buttonLabel', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.screens.update((screens) => screens.map((screen) => screen.id === id ? { ...screen, [key]: value } : screen));
  }
  protected addScreen(): void {
    if (this.screens().length >= 5) return;
    const index = this.nextScreenId++;
    this.screens.update((screens) => [...screens, { id: `SCREEN_${alphabeticId(index - 1)}`, title: `Pantalla ${index}`, buttonLabel: 'Continuar', elements: [] }]);
    this.activeScreenIndex.set(this.screens().length - 1);
    this.restartPreview();
  }
  protected removeScreen(id: string): void {
    if (this.screens().length <= 1) return;
    const next = this.screens().filter((screen) => screen.id !== id);
    this.screens.set(next);
    this.activeScreenIndex.set(Math.min(this.activeScreenIndex(), next.length - 1));
    this.restartPreview();
  }
  protected addField(screenId: string): void {
    const target = this.screens().find((screen) => screen.id === screenId);
    if (!target || fieldsIn(target).length >= 10) return;
    const id = this.nextFieldId++;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen,
      elements: [...screen.elements, { kind: 'field', id: `field_${id}`, key: `field_${id}`, label: '', type: 'text', required: false, sensitive: false, options: [] }],
    } : screen));
  }
  protected addTextBlock(screenId: string, variant: FlowTextVariant): void {
    const target = this.screens().find((screen) => screen.id === screenId);
    if (!target || target.elements.length >= 48) return;
    const text: Record<FlowTextVariant, string> = { heading: 'Encabezado de sección', body: 'Escribe aquí una indicación para el cliente.', caption: 'Nota breve para el cliente.' };
    const block: BuilderTextBlock = { kind: 'text', id: `text_${this.nextTextId++}`, variant, text: text[variant], markdown: false };
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, elements: [...screen.elements, block] } : screen));
  }
  protected removeElement(screenId: string, elementId: string): void {
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, elements: screen.elements.filter((element) => element.id !== elementId) } : screen));
  }
  protected moveElement(screenId: string, elementIndex: number, direction: -1 | 1): void {
    this.screens.update((screens) => screens.map((screen) => {
      if (screen.id !== screenId) return screen;
      const targetIndex = elementIndex + direction;
      if (targetIndex < 0 || targetIndex >= screen.elements.length) return screen;
      const elements = [...screen.elements];
      [elements[elementIndex], elements[targetIndex]] = [elements[targetIndex], elements[elementIndex]];
      return { ...screen, elements };
    }));
  }
  protected updateText(screenId: string, elementId: string, event: Event): void {
    const text = (event.target as HTMLTextAreaElement).value;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, elements: screen.elements.map((element) => element.id === elementId && element.kind === 'text' ? { ...element, text } : element) } : screen));
  }
  protected updateTextVariant(screenId: string, elementId: string, event: Event): void {
    const variant = (event.target as HTMLSelectElement).value as FlowTextVariant;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, elements: screen.elements.map((element) => element.id === elementId && element.kind === 'text' ? { ...element, variant, markdown: variant === 'heading' ? false : element.markdown } : element) } : screen));
  }
  protected updateMarkdown(screenId: string, elementId: string, event: Event): void {
    const markdown = (event.target as HTMLInputElement).checked;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? { ...screen, elements: screen.elements.map((element) => element.id === elementId && element.kind === 'text' ? { ...element, markdown } : element) } : screen));
  }
  protected updateField(screenId: string, fieldId: string, _key: 'label', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, elements: screen.elements.map((element) => {
        if (element.kind !== 'field' || element.id !== fieldId) return element;
        const usedKeys = new Set(screens.flatMap(fieldsIn).filter((item) => item.id !== fieldId).map((item) => item.key));
        const base = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase().slice(0, 32) || element.id;
        let nextKey = /^[a-z]/.test(base) ? base : `campo_${base}`;
        let suffix = 2;
        while (usedKeys.has(nextKey)) nextKey = `${base.slice(0, 28)}_${suffix++}`;
        return { ...element, label: value, key: nextKey };
      }),
    } : screen));
  }
  protected updateFieldType(screenId: string, fieldId: string, event: Event): void {
    const type = (event.target as HTMLSelectElement).value as FlowFieldType;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, elements: screen.elements.map((element) => element.kind === 'field' && element.id === fieldId ? { ...element, type } : element),
    } : screen));
  }
  protected updateOptions(screenId: string, fieldId: string, event: Event): void {
    const options = (event.target as HTMLTextAreaElement).value.split(/\r?\n/);
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, elements: screen.elements.map((element) => element.kind === 'field' && element.id === fieldId ? { ...element, options } : element),
    } : screen));
  }
  protected updateFieldFlag(screenId: string, fieldId: string, key: 'required' | 'sensitive', event: Event): void {
    const value = (event.target as HTMLInputElement).checked;
    this.screens.update((screens) => screens.map((screen) => screen.id === screenId ? {
      ...screen, elements: screen.elements.map((element) => element.kind === 'field' && element.id === fieldId ? { ...element, [key]: value } : element),
    } : screen));
  }
  protected resetBuilder(): void {
    this.editingFlowId.set(''); this.unsupportedDraft.set(false); this.loadedDraftId = '';
    this.name.set('Solicitud de información'); this.category.set('LEAD_GENERATION'); this.screens.set(sampleScreens());
    this.editorMode.set('visual'); this.rawFlowJsonText.set(JSON.stringify(toFlowJson(sampleScreens()), null, 2));
    this.jsonAiInstruction.set(''); this.jsonAiGenerating.set(false); this.jsonAiError.set(''); this.jsonAiSuggestion.set(null);
    this.activeScreenIndex.set(0); this.assistantPrompt.set(''); this.aiError.set(''); this.aiNotice.set('');
    this.restartPreview();
    this.saveError.set(''); this.saveNotice.set(''); this.nextFieldId = 4; this.nextTextId = 3; this.nextScreenId = 2;
  }
  protected cancelEdit(): void { this.editingFlowId.set(''); this.loadedDraftId = ''; this.resetBuilder(); this.cancelEditing.emit(); }
  protected async generateWithAi(): Promise<void> {
    this.aiError.set(''); this.aiNotice.set('');
    if (this.assistantPrompt().trim().length < 15) { this.aiError.set('Describe qué quieres recopilar con al menos 15 caracteres.'); return; }
    this.aiGenerating.set(true);
    try {
      const response = await fetch(this.accountScopedUrl('/admin/whatsapp/flows/assist'), {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: this.assistantPrompt().trim() }),
      });
      const result = await response.json() as FlowSuggestion & { error?: string };
      if (!response.ok) throw new Error(result.error || 'No se pudo preparar la propuesta.');
      if (!result.name || !Array.isArray(result.screens) || result.screens.length === 0) throw new Error('La propuesta de IA no tiene pantallas editables. Intenta de nuevo.');
      this.name.set(result.name);
      this.category.set(result.category);
      const generatedScreens: BuilderScreen[] = result.screens.map((screen) => ({
        id: screen.id,
        title: screen.title,
        buttonLabel: screen.buttonLabel,
        elements: screen.fields.map((field) => ({ ...field, kind: 'field' })),
      }));
      this.screens.set(generatedScreens);
      this.activeScreenIndex.set(0);
      this.restartPreview();
      this.nextScreenId = result.screens.length + 1;
      this.nextFieldId = generatedScreens.reduce((total, screen) => total + fieldsIn(screen).length, 0) + 1;
      this.nextTextId = 1;
      this.aiNotice.set('Propuesta lista. Revísala y edítala antes de crear el borrador.');
      this.saveError.set(''); this.saveNotice.set('');
    } catch (reason) {
      this.aiError.set(reason instanceof Error ? reason.message : 'No se pudo preparar la propuesta.');
    } finally { this.aiGenerating.set(false); }
  }
  protected async createDraft(): Promise<void> {
    this.saveError.set(''); this.saveNotice.set('');
    if (this.validationErrors().length) { this.saveError.set(this.validationErrors()[0]); return; }
    const flowJson = this.editorMode() === 'json' ? this.parsedRawFlowJson().value : toFlowJson(this.screens());
    if (!flowJson) { this.saveError.set('Corrige el JSON antes de guardar.'); return; }
    const editing = Boolean(this.editingFlowId());
    this.saving.set(true);
    try {
      const endpoint = this.accountScopedUrl(editing ? `/admin/whatsapp/flows/${encodeURIComponent(this.editingFlowId())}/edit` : '/admin/whatsapp/flows');
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.name().trim(), categories: [this.category()], flowJson }),
      });
      const result = await response.json() as { error?: string; validation_errors?: unknown[] };
      if (!response.ok) throw new Error(result.error || 'Meta no pudo crear el borrador. Revisa los campos y vuelve a intentarlo.');
      if (result.validation_errors?.length) {
        this.saveError.set('Meta guardó el Flow, pero encontró validaciones: ' + result.validation_errors.map((entry) => typeof entry === 'object' && entry && 'message' in entry ? String((entry as { message: unknown }).message) : String(entry)).join(' · '));
      } else this.saveNotice.set(editing ? 'Borrador actualizado. Revisa sus validaciones antes de publicarlo.' : 'Borrador creado en Meta. Revisa el estado y los errores de validación antes de publicarlo.');
      this.saved.emit(editing ? 'updated' : 'created');
      if (editing) this.editingFlowId.set('');
    } catch (reason) {
      this.saveError.set(reason instanceof Error ? reason.message : 'No se pudo crear el Flow.');
    } finally { this.saving.set(false); }
  }

  private accountScopedUrl(path: string): string {
    const accountId = this.accountId();
    if (!accountId) return path;
    return `${path}${path.includes('?') ? '&' : '?'}accountId=${encodeURIComponent(accountId)}`;
  }
}
