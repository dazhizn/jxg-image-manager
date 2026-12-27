import { App, Modal, Setting } from 'obsidian';
import { ImageCategory } from './types';
import { parseKeywords } from './utils';

export interface ImageImportResult {
	files: File[];
	description: string;
	keywords: string[];
	namePrefix: string;
}

/** 打开系统文件选择器，支持多选；用户取消时返回空数组。 */
export function pickLocalImages(): Promise<File[]> {
	return new Promise((resolve) => {
		const input = activeDocument.createElement('input');
		input.type = 'file';
		input.multiple = true;
		input.accept = 'image/*';
		input.setAttr('hidden', '');
		activeDocument.body.appendChild(input);

		let settled = false;
		const finish = (files: File[]): void => {
			if (settled) {
				return;
			}
			settled = true;
			input.remove();
			resolve(files);
		};

		input.addEventListener('change', () => finish(Array.from(input.files ?? [])), { once: true });
		input.addEventListener('cancel', () => finish([]), { once: true });
		input.click();
	});
}

/** 本地图片导入对话框：选择要导入的文件并填写批量描述、关键词和名称前缀。 */
export class ImageImportModal extends Modal {
	private selected = new Set<File>();

	constructor(
		app: App,
		private readonly files: File[],
		private readonly category: ImageCategory,
		private readonly extensions: string[],
		private readonly onSubmit: (result: ImageImportResult) => void,
	) {
		super(app);
		this.files.forEach((file) => this.selected.add(file));
	}

	onOpen(): void {
		this.modalEl.addClass('jxg-dialog');
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('jxg-image-batch-index-modal', 'jxg-image-import-modal');
		contentEl.createEl('h2', { text: `导入图片到「${this.category.name}」` });

		const allowed = new Set(this.extensions.map((ext) => ext.toLowerCase().replace(/^\./, '')));
		const usable = this.files.filter((file) => allowed.has(this.extensionOf(file.name)));
		const skipped = this.files.length - usable.length;
		contentEl.createEl('p', {
			text: `已选择 ${this.files.length} 个文件，可导入 ${usable.length} 张，已选择 ${this.selected.size} 张。`
				+ (skipped > 0 ? ` 已忽略 ${skipped} 个不支持的格式。` : ''),
		});

		if (usable.length === 0) {
			new Setting(contentEl)
				.addButton((button) => button.setButtonText('关闭').onClick(() => this.close()));
			return;
		}

		new Setting(contentEl)
			.setName('批量描述')
			.setDesc('会写入到所有选中图片。')
			.addTextArea((text) => text.setValue(this.description).onChange((value) => {
				this.description = value;
			}));

		new Setting(contentEl)
			.setName('批量关键词')
			.setDesc('用逗号或换行分隔，会写入到所有选中图片，用于后续关键词筛选。')
			.addTextArea((text) => text.setValue(this.keywords).onChange((value) => {
				this.keywords = value;
			}));

		new Setting(contentEl)
			.setName('批量名称前缀')
			.setDesc('可选。填写后图片名称会变为：前缀 1、前缀 2……；留空则使用原文件名。')
			.addText((text) => text.setValue(this.namePrefix).onChange((value) => {
				this.namePrefix = value;
			}));

		const actions = contentEl.createDiv({ cls: 'jxg-image-batch-index-actions' });
		actions.createEl('button', { text: '全选' }).onclick = () => {
			usable.forEach((file) => this.selected.add(file));
			this.render();
		};
		actions.createEl('button', { text: '清空' }).onclick = () => {
			this.selected.clear();
			this.render();
		};

		const list = contentEl.createDiv({ cls: 'jxg-image-batch-index-list' });
		for (const file of usable) {
			const row = list.createDiv({ cls: 'jxg-image-batch-index-row' });
			const checkbox = row.createEl('input', { type: 'checkbox' });
			checkbox.checked = this.selected.has(file);
			checkbox.onchange = () => {
				if (checkbox.checked) {
					this.selected.add(file);
				} else {
					this.selected.delete(file);
				}
			};
			row.createSpan({ text: `${file.name} (${this.formatSize(file.size)})` });
		}

		new Setting(contentEl)
			.addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
			.addButton((button) => button.setButtonText('导入').setCta().onClick(() => this.submit(usable)));
	}

	private description = '';
	private keywords = '';
	private namePrefix = '';

	private submit(usable: File[]): void {
		const selected = usable.filter((file) => this.selected.has(file));
		if (selected.length === 0) {
			return;
		}
		this.onSubmit({
			files: selected,
			description: this.description.trim(),
			keywords: parseKeywords(this.keywords),
			namePrefix: this.namePrefix.trim(),
		});
		this.close();
	}

	private extensionOf(name: string): string {
		const dotIndex = name.lastIndexOf('.');
		return dotIndex > 0 ? name.slice(dotIndex + 1).toLowerCase() : '';
	}

	private formatSize(size: number): string {
		if (size < 1024) {
			return `${size} B`;
		}
		if (size < 1024 * 1024) {
			return `${(size / 1024).toFixed(1)} KB`;
		}
		return `${(size / (1024 * 1024)).toFixed(1)} MB`;
	}
}
