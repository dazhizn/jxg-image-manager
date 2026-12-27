import { Vault } from 'obsidian';
import { ImageCategory } from './types';
import { basename, normalizeVaultPath, stripTrailingSlash } from './utils';

/** 图片库根目录：其直属子文件夹即分类文件夹。 */
export const LIBRARY_ROOT = '_images';
export const CATEGORY_METADATA_FILE = 'jxg_image.json';

/** 判断路径是否为图片库根目录下的直属子文件夹（不含根目录本身）。 */
export function isLibraryCategoryFolder(folderPath: string): boolean {
	const normalized = stripTrailingSlash(normalizeVaultPath(folderPath));
	const prefix = `${LIBRARY_ROOT}/`;
	if (normalized.length <= prefix.length || !normalized.toLowerCase().startsWith(prefix.toLowerCase())) {
		return false;
	}
	return !normalized.slice(prefix.length).includes('/');
}

/**
 * 扫描图片库 _images 下的直属子文件夹，返回尚未登记到设置中的分类。
 * 已有分类（按 folderPath 或 name 匹配）不会重复创建，文件按路径顺序自然排序。
 */
export async function discoverLibraryCategories(vault: Vault, existing: ImageCategory[]): Promise<ImageCategory[]> {
	const usedFolders = new Set(existing.map((category) => stripTrailingSlash(normalizeVaultPath(category.folderPath)).toLowerCase()));
	const usedNames = new Set(existing.map((category) => category.name));
	const discovered: ImageCategory[] = [];
	let listing;
	try {
		if (!(await vault.adapter.exists(LIBRARY_ROOT))) {
			return discovered;
		}
		listing = await vault.adapter.list(LIBRARY_ROOT);
	} catch (error) {
		console.error(error);
		return discovered;
	}
	for (const folderPath of [...listing.folders].sort((a, b) => a.localeCompare(b, 'zh'))) {
		const path = stripTrailingSlash(normalizeVaultPath(folderPath));
		if (!isLibraryCategoryFolder(path)) {
			continue;
		}
		const name = basename(path);
		if (!name || name.startsWith('.')) {
			continue;
		}
		const key = path.toLowerCase();
		if (usedFolders.has(key) || usedNames.has(name)) {
			continue;
		}
		usedFolders.add(key);
		usedNames.add(name);
		discovered.push({
			name,
			folderPath: path,
			metadataPath: `${path}/${CATEGORY_METADATA_FILE}`,
		});
	}
	return discovered;
}
