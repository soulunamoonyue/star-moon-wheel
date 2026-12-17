import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EventDefSchema,
  ItemDefSchema,
  MapTemplateSchema,
  RulesetPresetSchema,
} from '../../shared/schemas';
import type { EventDef, ItemDef, MapTemplate, RulesetPreset } from '../../shared/types';

export class ContentRegistry {
  private maps = new Map<string, MapTemplate>();
  private items = new Map<string, ItemDef>();
  private events = new Map<string, EventDef>();
  private presets = new Map<string, RulesetPreset>();

  private lastContentDir: string | undefined;
  private customContentDir: string | null = null;
  private builtInMapIds = new Set<string>();
  private builtInItemIds = new Set<string>();
  private builtInEventIds = new Set<string>();
  private customMapIds = new Set<string>();
  private customItemIds = new Set<string>();
  private customEventIds = new Set<string>();

  constructor(customContentDir?: string) {
    if (customContentDir) {
      this.customContentDir = customContentDir;
    }
  }

  loadFromDir(contentDir?: string, customDir?: string): void {
    const baseDir =
      contentDir ?? fileURLToPath(new URL('../../content', import.meta.url));
    this.lastContentDir = baseDir;
    if (customDir !== undefined) {
      this.customContentDir = customDir;
    }

    this.maps.clear();
    this.items.clear();
    this.events.clear();
    this.presets.clear();
    this.builtInMapIds.clear();
    this.builtInItemIds.clear();
    this.builtInEventIds.clear();
    this.customMapIds.clear();
    this.customItemIds.clear();
    this.customEventIds.clear();

    const mapsDir = path.join(baseDir, 'maps');
    if (fs.existsSync(mapsDir)) {
      for (const file of fs.readdirSync(mapsDir).filter((f) => f.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(path.join(mapsDir, file), 'utf8'));
        const parsed = MapTemplateSchema.parse(raw);
        this.maps.set(parsed.id, parsed);
        this.builtInMapIds.add(parsed.id);
      }
    }

    const itemsDir = path.join(baseDir, 'items');
    if (fs.existsSync(itemsDir)) {
      for (const file of fs.readdirSync(itemsDir).filter((f) => f.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(path.join(itemsDir, file), 'utf8'));
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const entry of arr) {
          const parsed = ItemDefSchema.parse(entry);
          this.items.set(parsed.id, parsed);
          this.builtInItemIds.add(parsed.id);
        }
      }
    }

    const eventsDir = path.join(baseDir, 'events');
    if (fs.existsSync(eventsDir)) {
      for (const file of fs.readdirSync(eventsDir).filter((f) => f.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(path.join(eventsDir, file), 'utf8'));
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const entry of arr) {
          const parsed = EventDefSchema.parse(entry);
          this.events.set(parsed.id, parsed);
          this.builtInEventIds.add(parsed.id);
        }
      }
    }

    const rulesetsDir = path.join(baseDir, 'rulesets');
    if (fs.existsSync(rulesetsDir)) {
      for (const file of fs.readdirSync(rulesetsDir).filter((f) => f.endsWith('.json'))) {
        const raw = JSON.parse(fs.readFileSync(path.join(rulesetsDir, file), 'utf8'));
        const arr = Array.isArray(raw) ? raw : [raw];
        for (const entry of arr) {
          const parsed = RulesetPresetSchema.parse(entry);
          this.presets.set(parsed.id, parsed);
        }
      }
    }

    this.loadCustomFromDir(this.getResolvedCustomDir());
  }

  getResolvedCustomDir(): string {
    if (this.customContentDir) return this.customContentDir;
    const baseDir =
      this.lastContentDir ?? fileURLToPath(new URL('../../content', import.meta.url));
    return path.join(baseDir, 'custom');
  }

  private loadCustomFromDir(customDir: string): void {
    if (!fs.existsSync(customDir)) return;

    const readJsonArray = (filename: string): unknown[] => {
      const target = path.join(customDir, filename);
      if (!fs.existsSync(target)) return [];
      const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
      return Array.isArray(raw) ? raw : [raw];
    };

    for (const entry of readJsonArray('custom-maps.json')) {
      const parsed = MapTemplateSchema.parse(entry);
      if (!this.builtInMapIds.has(parsed.id)) {
        this.maps.set(parsed.id, parsed);
        this.customMapIds.add(parsed.id);
      }
    }

    for (const entry of readJsonArray('custom-items.json')) {
      const parsed = ItemDefSchema.parse(entry);
      if (!this.builtInItemIds.has(parsed.id)) {
        this.items.set(parsed.id, parsed);
        this.customItemIds.add(parsed.id);
      }
    }

    for (const entry of readJsonArray('custom-events.json')) {
      const parsed = EventDefSchema.parse(entry);
      if (!this.builtInEventIds.has(parsed.id)) {
        this.events.set(parsed.id, parsed);
        this.customEventIds.add(parsed.id);
      }
    }
  }

  reload(): {
    itemsCount: number;
    eventsCount: number;
    mapsCount: number;
    customItemIds: string[];
    customEventIds: string[];
    customMapIds: string[];
  } {
    this.loadFromDir(this.lastContentDir, this.customContentDir ?? undefined);
    return {
      itemsCount: this.items.size,
      eventsCount: this.events.size,
      mapsCount: this.maps.size,
      customItemIds: Array.from(this.customItemIds),
      customEventIds: Array.from(this.customEventIds),
      customMapIds: Array.from(this.customMapIds),
    };
  }

  listCustomIds(): { itemIds: string[]; eventIds: string[]; mapIds: string[] } {
    return {
      itemIds: Array.from(this.customItemIds),
      eventIds: Array.from(this.customEventIds),
      mapIds: Array.from(this.customMapIds),
    };
  }

  validateRaw(
    kind: 'item' | 'event' | 'map',
    payload: unknown,
  ): { ok: true; data: ItemDef | EventDef | MapTemplate } | { ok: false; errors: string[] } {
    const schema =
      kind === 'item'
        ? ItemDefSchema
        : kind === 'event'
          ? EventDefSchema
          : MapTemplateSchema;
    const result = schema.safeParse(payload);
    if (result.success) {
      return { ok: true, data: result.data };
    }
    return {
      ok: false,
      errors: result.error.issues.map(
        (issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`,
      ),
    };
  }

  private readCustomArray<T>(filename: string): T[] {
    const target = path.join(this.getResolvedCustomDir(), filename);
    if (!fs.existsSync(target)) return [];
    const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
    return (Array.isArray(raw) ? raw : [raw]) as T[];
  }

  private writeCustomArray(filename: string, items: unknown[]): void {
    const customDir = this.getResolvedCustomDir();
    fs.mkdirSync(customDir, { recursive: true });
    fs.writeFileSync(
      path.join(customDir, filename),
      JSON.stringify(items, null, 2),
      'utf8',
    );
  }

  saveCustomItem(raw: unknown): ItemDef {
    const parsed = ItemDefSchema.parse(raw);
    if (this.builtInItemIds.has(parsed.id)) {
      throw new Error(`无法覆盖内置道具 ID: ${parsed.id}，请换一个自定义 ID`);
    }
    const list = this.readCustomArray<ItemDef>('custom-items.json').filter(
      (item) => item.id !== parsed.id,
    );
    list.push(parsed);
    this.writeCustomArray('custom-items.json', list);
    this.items.set(parsed.id, parsed);
    this.customItemIds.add(parsed.id);
    return parsed;
  }

  saveCustomEvent(raw: unknown): EventDef {
    const parsed = EventDefSchema.parse(raw);
    if (this.builtInEventIds.has(parsed.id)) {
      throw new Error(`无法覆盖内置事件 ID: ${parsed.id}，请换一个自定义 ID`);
    }
    const list = this.readCustomArray<EventDef>('custom-events.json').filter(
      (ev) => ev.id !== parsed.id,
    );
    list.push(parsed);
    this.writeCustomArray('custom-events.json', list);
    this.events.set(parsed.id, parsed);
    this.customEventIds.add(parsed.id);
    return parsed;
  }

  deleteCustomEntry(kind: 'item' | 'event' | 'map', id: string): boolean {
    if (
      (kind === 'item' && this.builtInItemIds.has(id)) ||
      (kind === 'event' && this.builtInEventIds.has(id)) ||
      (kind === 'map' && this.builtInMapIds.has(id))
    ) {
      throw new Error(`内置${kind} (${id}) 不可删除`);
    }
    const filename =
      kind === 'item'
        ? 'custom-items.json'
        : kind === 'event'
          ? 'custom-events.json'
          : 'custom-maps.json';
    const existing = this.readCustomArray<{ id: string }>(filename);
    const next = existing.filter((entry) => entry.id !== id);
    if (next.length === existing.length) {
      return false;
    }
    this.writeCustomArray(filename, next);
    this.reload();
    return true;
  }

  registerMapTemplate(raw: unknown): MapTemplate {
    const parsed = MapTemplateSchema.parse(raw);
    this.maps.set(parsed.id, parsed);
    return parsed;
  }

  registerItem(raw: unknown): ItemDef {
    const parsed = ItemDefSchema.parse(raw);
    this.items.set(parsed.id, parsed);
    return parsed;
  }

  registerEvent(raw: unknown): EventDef {
    const parsed = EventDefSchema.parse(raw);
    this.events.set(parsed.id, parsed);
    return parsed;
  }

  getMapTemplate(id: string): MapTemplate {
    const found = this.maps.get(id);
    if (!found) {
      throw new Error(`Unknown map template: ${id}`);
    }
    return found;
  }

  listMapTemplates(): MapTemplate[] {
    return Array.from(this.maps.values());
  }

  getItem(id: string): ItemDef | undefined {
    return this.items.get(id);
  }

  listItems(): ItemDef[] {
    return Array.from(this.items.values());
  }

  getEvent(id: string): EventDef | undefined {
    return this.events.get(id);
  }

  listEvents(): EventDef[] {
    return Array.from(this.events.values());
  }

  getPreset(id: string): RulesetPreset {
    const found = this.presets.get(id);
    if (!found) {
      throw new Error(`Unknown ruleset preset: ${id}`);
    }
    return found;
  }

  listPresets(): RulesetPreset[] {
    return Array.from(this.presets.values());
  }
}

let defaultRegistry: ContentRegistry | null = null;

export function getDefaultRegistry(): ContentRegistry {
  if (!defaultRegistry) {
    defaultRegistry = new ContentRegistry();
    defaultRegistry.loadFromDir();
  }
  return defaultRegistry;
}
