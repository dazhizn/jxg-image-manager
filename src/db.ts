import { Notice, Vault } from 'obsidian';
import { CategorizedEntry, DATABASE_INDEX_PATH, DatabaseIndexMetadata, ImageCategory, MetadataEntry, MetadataStore } from './types';
import { dirname, ensureParentFolder, normalizeVaultPath } from './utils';

const LEGACY_METADATA_FILE = 'image_metadata.json';

export class ClassificationDB {
	constructor(private readonly vault: Vault) {}

	private async readStore(path: string, notifyOnError: boolean): Promise<MetadataStore | null> {
		const normalized = normalizeVaultPath(path);
		if (!(await this.vault.adapter.exists(normalized))) {
			return null;
		}
		try {
			const raw = await this.vault.adapter.read(normalized);
			const parsed = JSON.parse(raw) as MetadataStore;
			return parsed && typeof parsed === 'object' ? parsed : {};
		} catch (error) {
			console.error(error);
			if (notifyOnError) {
				new Notice(`无法读取元数据文件：${normalized}`);
			}
			return null;
		}
	}

	private async writeStore(path: string, store: MetadataStore): Promise<void> {
		const normalized = normalizeVaultPath(path);
		await ensureParentFolder(this.vault, normalized);
		if (await this.vault.adapter.exists(normalized)) {
			const raw = await this.vault.adapter.read(normalized);
			await this.vault.adapter.write(`${normalized}.bak`, raw);
		}
		await this.vault.adapter.write(normalized, `${JSON.stringify(store, null, '\t')}\n`);
	}

	async load(category: ImageCategory): Promise<MetadataStore> {
		return (await this.readStore(category.metadataPath, true)) ?? {};
	}

	async save(category: ImageCategory, store: MetadataStore): Promise<void> {
		await this.writeStore(category.metadataPath, store);
	}

	/**
	 * 旧版元数据文件为同目录下的 image_metadata.json；新版文件缺失或为空对象时，
	 * 把旧数据复制到新路径（保留旧文件不改动）。仅在首次发现分类时调用。
	 */
	async migrateFromLegacy(category: ImageCategory): Promise<boolean> {
		const path = normalizeVaultPath(category.metadataPath);
		const current = await this.readStore(path, false);
		if (current && Object.keys(current).length > 0) {
			return false;
		}
		const legacyPath = normalizeVaultPath(`${dirname(path)}/${LEGACY_METADATA_FILE}`);
		if (legacyPath === path) {
			return false;
		}
		const legacy = await this.readStore(legacyPath, false);
		if (!legacy || Object.keys(legacy).length === 0) {
			return false;
		}
		await this.writeStore(path, legacy);
		return true;
	}

	async get(category: ImageCategory, path: string): Promise<MetadataEntry | null> {
		const store = await this.load(category);
		return store[normalizeVaultPath(path)] ?? null;
	}

	async upsert(category: ImageCategory, path: string, entry: MetadataEntry): Promise<void> {
		const store = await this.load(category);
		store[normalizeVaultPath(path)] = entry;
		await this.save(category, store);
	}

	async remove(category: ImageCategory, path: string): Promise<MetadataEntry | null> {
		const store = await this.load(category);
		const normalized = normalizeVaultPath(path);
		const entry = store[normalized] ?? null;
		if (entry) {
			delete store[normalized];
			await this.save(category, store);
		}
		return entry;
	}

	async renameKey(category: ImageCategory, oldPath: string, newPath: string): Promise<void> {
		const store = await this.load(category);
		const oldNormalized = normalizeVaultPath(oldPath);
		const entry = store[oldNormalized];
		if (!entry) {
			return;
		}
		delete store[oldNormalized];
		store[normalizeVaultPath(newPath)] = {
			...entry,
			lastModified: new Date().toISOString(),
		};
		await this.save(category, store);
	}

	async moveEntry(source: ImageCategory, target: ImageCategory, oldPath: string, newPath: string): Promise<MetadataEntry | null> {
		const entry = await this.remove(source, oldPath);
		if (!entry) {
			return null;
		}
		const moved = {
			...entry,
			lastModified: new Date().toISOString(),
		};
		await this.upsert(target, newPath, moved);
		return moved;
	}

	async findByPath(categories: ImageCategory[], path: string): Promise<{ category: ImageCategory; entry: MetadataEntry } | null> {
		const normalized = normalizeVaultPath(path);
		for (const category of categories) {
			const store = await this.load(category);
			const entry = store[normalized];
			if (entry) {
				return { category, entry };
			}
		}
		return null;
	}

	async allEntries(categories: ImageCategory[]): Promise<CategorizedEntry[]> {
		const result: CategorizedEntry[] = [];
		for (const category of categories) {
			const store = await this.load(category);
			for (const [path, entry] of Object.entries(store)) {
				result.push({ category, path, entry });
			}
		}
		return result;
	}

	async saveDatabaseIndex(categories: ImageCategory[]): Promise<void> {
		const entries = await this.allEntries(categories);
		const keywords = [...new Set(entries.flatMap((item) => item.entry.keywords))].sort((a, b) => a.localeCompare(b));
		const metadata: DatabaseIndexMetadata = {
			lastUpdated: new Date().toISOString(),
			categories: categories.map((category) => ({
				name: category.name,
				folderPath: category.folderPath,
				metadataPath: category.metadataPath,
				isDefault: category.isDefault === true,
				imageCount: entries.filter((item) => item.category.name === category.name).length,
			})),
			keywords,
		};
		await ensureParentFolder(this.vault, DATABASE_INDEX_PATH);
		await this.vault.adapter.write(DATABASE_INDEX_PATH, `${JSON.stringify(metadata, null, '\t')}\n`);
	}
}
