import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  Download,
  FolderPlus,
  Plus,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { db } from '@/lib/db';
import {
  createCategory,
  createMenuItem,
  importDhabaTemplate,
  toggleMenuItemAvailability,
  updateVariantPrice,
} from '@/lib/dataLayer';
import { formatRupees, parseRupeesToPaise } from '@/lib/billing';
import { itemLabel, t } from '@/lib/i18n';
import { useAppStore } from '@/store/useAppStore';
import type { ItemVariant } from '@/types/domain';

interface DraftVariant {
  label: string;
  priceRupees: string;
}

export function MenuPage() {
  const restaurantId = useAppStore((s) => s.restaurantId);
  const lang = useAppStore((s) => s.language);

  const [selectedCatId, setSelectedCatId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  // Add Category inline
  const [showAddCat, setShowAddCat] = useState(false);
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameHi, setCatNameHi] = useState('');

  // Add Item Modal
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemNameEn, setItemNameEn] = useState('');
  const [itemNameHi, setItemNameHi] = useState('');
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemVeg, setItemVeg] = useState(true);
  const [draftVariants, setDraftVariants] = useState<DraftVariant[]>([
    { label: 'Half', priceRupees: '' },
    { label: 'Full', priceRupees: '' },
  ]);
  const [formError, setFormError] = useState('');

  // Inline variant price edit
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [editingPriceStr, setEditingPriceStr] = useState('');

  const categories = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      return db.categories.where('restaurant_id').equals(restaurantId).sortBy('sort_order');
    },
    [restaurantId],
    []
  );

  const items = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      return db.menu_items.where('restaurant_id').equals(restaurantId).sortBy('sort_order');
    },
    [restaurantId],
    []
  );

  const variants = useLiveQuery(
    async () => {
      if (!restaurantId) return [];
      return db.item_variants.where('restaurant_id').equals(restaurantId).toArray();
    },
    [restaurantId],
    []
  );

  const variantsByItem = useMemo(() => {
    const map = new Map<string, ItemVariant[]>();
    for (const v of variants ?? []) {
      const arr = map.get(v.item_id) ?? [];
      arr.push(v);
      map.set(v.item_id, arr);
    }
    return map;
  }, [variants]);

  const catMap = useMemo(() => {
    return new Map((categories ?? []).map((c) => [c.id, c]));
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items ?? []).filter((item) => {
      if (selectedCatId !== 'all' && item.category_id !== selectedCatId) return false;
      if (q) {
        const hitEn = item.name.toLowerCase().includes(q);
        const hitHi = item.name_hi.toLowerCase().includes(q);
        if (!hitEn && !hitHi) return false;
      }
      return true;
    });
  }, [items, selectedCatId, search]);

  const handleImportTemplate = async () => {
    if (!restaurantId) return;
    const added = await importDhabaTemplate(restaurantId);
    setNotice(
      lang === 'hi'
        ? added > 0
          ? `${added} नए नॉर्थ इंडियन आइटम मेनू में जोड़े गए`
          : 'सभी टेम्पलेट आइटम पहले से मौजूद हैं'
        : added > 0
          ? `Added ${added} North Indian dhaba items to menu`
          : 'All template items are already in your menu'
    );
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId || !catNameEn.trim()) return;
    const created = await createCategory({
      restaurantId,
      name: catNameEn,
      name_hi: catNameHi,
    });
    setCatNameEn('');
    setCatNameHi('');
    setShowAddCat(false);
    setItemCategoryId(created.id);
    setNotice(lang === 'hi' ? 'नई कैटेगरी जुड़ गई' : 'Category added');
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handleOpenAddItem = () => {
    setFormError('');
    setItemNameEn('');
    setItemNameHi('');
    setItemVeg(true);
    setItemCategoryId(
      selectedCatId !== 'all' ? selectedCatId : categories?.[0]?.id ?? ''
    );
    setDraftVariants([
      { label: 'Half', priceRupees: '' },
      { label: 'Full', priceRupees: '' },
    ]);
    setShowAddItem(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId) return;
    if (!itemNameEn.trim()) {
      setFormError(lang === 'hi' ? 'आइटम का अंग्रेज़ी नाम लिखें' : 'Item English name is required');
      return;
    }
    const catId = itemCategoryId || categories?.[0]?.id;
    if (!catId) {
      setFormError(
        lang === 'hi'
          ? 'पहले एक कैटेगरी जोड़ें या टेम्पलेट इम्पोर्ट करें'
          : 'Create a category or import template first'
      );
      return;
    }
    const validVariants = draftVariants
      .filter((v) => v.priceRupees.trim() !== '')
      .map((v) => ({
        label: v.label.trim() || 'Full',
        price_paise: parseRupeesToPaise(v.priceRupees),
      }));

    if (validVariants.length === 0) {
      setFormError(
        lang === 'hi' ? 'कम से कम एक दाम (₹) डालें' : 'Enter at least one variant price (₹)'
      );
      return;
    }

    await createMenuItem({
      restaurantId,
      categoryId: catId,
      name: itemNameEn,
      name_hi: itemNameHi,
      veg: itemVeg,
      variants: validVariants,
    });
    setShowAddItem(false);
    setNotice(lang === 'hi' ? 'नया आइटम जुड़ गया' : 'Menu item added');
    window.setTimeout(() => setNotice(null), 3000);
  };

  const startEditPrice = (v: ItemVariant) => {
    setEditingVariantId(v.id);
    setEditingPriceStr(String(v.price_paise / 100));
  };

  const saveEditPrice = async (variantId: string) => {
    const paise = parseRupeesToPaise(editingPriceStr);
    await updateVariantPrice(variantId, paise);
    setEditingVariantId(null);
    setEditingPriceStr('');
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <UtensilsCrossed className="h-6 w-6 text-[#C2410C]" />
          <h1 className="text-xl font-bold text-[#1C1917]">{t('navMenu', lang)}</h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleImportTemplate()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#E7E5E4] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#FAFAF9]"
          >
            <Download className="h-5 w-5 text-[#C2410C]" />
            <span>
              {lang === 'hi'
                ? 'नॉर्थ इंडियन टेम्पलेट लाएं'
                : 'Import North Indian Template'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenAddItem}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-4 text-sm font-bold text-white hover:bg-[#9A3412]"
          >
            <Plus className="h-5 w-5" />
            <span>{lang === 'hi' ? 'आइटम जोड़ें' : 'Add Item'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#15803D]/30 bg-[#F0FDF4] px-4 py-3 text-sm font-semibold text-[#15803D]">
          {notice}
        </div>
      )}

      {/* Search + Inline Add Category */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#57534E]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('search', lang)}
            className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white pl-10 pr-4 text-base text-[#1C1917] placeholder:text-[#57534E] focus:border-[#C2410C] focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => setShowAddCat((v) => !v)}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#E7E5E4] bg-white px-4 text-sm font-semibold text-[#1C1917] hover:bg-[#FAFAF9]"
        >
          <FolderPlus className="h-5 w-5 text-[#57534E]" />
          <span>{lang === 'hi' ? 'नई कैटेगरी' : 'Add Category'}</span>
        </button>
      </div>

      {showAddCat && (
        <form
          onSubmit={(e) => void handleAddCategory(e)}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E7E5E4] bg-white p-4"
        >
          <div className="min-w-[180px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'नाम (English)' : 'Category Name (English)'}
            </label>
            <input
              type="text"
              required
              value={catNameEn}
              onChange={(e) => setCatNameEn(e.target.value)}
              placeholder="e.g. Paneer Specials"
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <div className="min-w-[180px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-[#57534E]">
              {lang === 'hi' ? 'नाम (हिन्दी)' : 'Category Name (Hindi)'}
            </label>
            <input
              type="text"
              value={catNameHi}
              onChange={(e) => setCatNameHi(e.target.value)}
              placeholder="जैसे पनीर स्पेशल"
              className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 text-sm font-bold text-white"
          >
            <Check className="h-5 w-5" />
            <span>{t('save', lang)}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddCat(false)}
            className="min-h-[48px] rounded-xl border border-[#E7E5E4] px-4 text-sm font-semibold text-[#57534E]"
          >
            {t('cancel', lang)}
          </button>
        </form>
      )}

      {/* Category Filter Chips */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          type="button"
          onClick={() => setSelectedCatId('all')}
          className={`min-h-[44px] shrink-0 rounded-xl border px-4 text-sm font-semibold ${
            selectedCatId === 'all'
              ? 'border-[#C2410C] bg-[#C2410C] text-white'
              : 'border-[#E7E5E4] bg-white text-[#1C1917]'
          }`}
        >
          {t('all', lang)} ({items?.length ?? 0})
        </button>
        {(categories ?? []).map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCatId(cat.id)}
            className={`min-h-[44px] shrink-0 rounded-xl border px-4 text-sm font-semibold ${
              selectedCatId === cat.id
                ? 'border-[#C2410C] bg-[#C2410C] text-white'
                : 'border-[#E7E5E4] bg-white text-[#1C1917]'
            }`}
          >
            {itemLabel(cat, lang)}
          </button>
        ))}
      </div>

      {/* Menu Items List */}
      {filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-[#E7E5E4] bg-white px-6 py-14 text-center">
          <UtensilsCrossed className="mb-3 h-10 w-10 text-[#57534E]" />
          <p className="text-base font-semibold text-[#1C1917]">{t('noItemsFound', lang)}</p>
          <p className="mt-1 text-sm text-[#57534E]">
            {lang === 'hi'
              ? 'ऊपर से टेम्पलेट लाएं या नया आइटम जोड़ें'
              : 'Import the North Indian template or add a new item above'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredItems.map((item) => {
            const cat = catMap.get(item.category_id);
            const itemVars = variantsByItem.get(item.id) ?? [];

            return (
              <div
                key={item.id}
                className={`flex flex-col gap-3 rounded-xl border border-[#E7E5E4] bg-white p-4 sm:flex-row sm:items-center sm:justify-between ${
                  !item.available ? 'opacity-75' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    {/* Crisp Veg / Non-Veg Square Mark */}
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border-2 ${
                        item.veg ? 'border-[#15803D]' : 'border-[#B91C1C]'
                      }`}
                      title={item.veg ? t('veg', lang) : t('nonVeg', lang)}
                    >
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          item.veg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                        }`}
                      />
                    </span>

                    <div className="min-w-0">
                      <h2 className="truncate text-base font-bold text-[#1C1917]">
                        {itemLabel(item, lang)}
                      </h2>
                      <p className="text-xs text-[#57534E]">
                        {lang === 'hi' ? item.name : item.name_hi}
                        {cat ? ` • ${itemLabel(cat, lang)}` : ''}
                        {' • '}
                        {item.veg ? t('veg', lang) : t('nonVeg', lang)}
                      </p>
                    </div>
                  </div>

                  {/* Clickable Variant Prices */}
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {itemVars.map((v) =>
                      editingVariantId === v.id ? (
                        <div key={v.id} className="inline-flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#57534E]">{v.label}: ₹</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            autoFocus
                            value={editingPriceStr}
                            onChange={(e) => setEditingPriceStr(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void saveEditPrice(v.id);
                              if (e.key === 'Escape') setEditingVariantId(null);
                            }}
                            className="h-10 w-20 rounded-lg border border-[#C2410C] px-2 text-sm font-bold tabular-nums focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void saveEditPrice(v.id)}
                            className="inline-flex h-10 items-center rounded-lg bg-[#15803D] px-2.5 text-xs font-bold text-white"
                          >
                            {t('save', lang)}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingVariantId(null)}
                            className="inline-flex h-10 items-center rounded-lg border border-[#E7E5E4] px-2 text-xs font-semibold text-[#57534E]"
                          >
                            <X className="h-4 w-4" />
                            <span>{t('cancel', lang)}</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => startEditPrice(v)}
                          title={lang === 'hi' ? 'दाम बदलें' : 'Click to edit price'}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] px-3 text-sm font-semibold text-[#1C1917] hover:border-[#C2410C]"
                        >
                          <span className="text-[#57534E]">{v.label}</span>
                          <span className="font-bold tabular-nums">
                            {formatRupees(v.price_paise)}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Accessible Available / Sold Out Toggle */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.available}
                  onClick={() => void toggleMenuItemAvailability(item.id, !item.available)}
                  className={`inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2.5 rounded-xl border px-4 text-sm font-bold transition-colors ${
                    item.available
                      ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#15803D]'
                      : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  <span
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                      item.available ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        item.available ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                  <span>{item.available ? t('available', lang) : t('soldOut', lang)}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Item Modal */}
      {showAddItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3">
          <form
            onSubmit={(e) => void handleSaveItem(e)}
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-[#E7E5E4] bg-white shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-[#E7E5E4] px-4 py-3">
              <h2 className="text-lg font-bold text-[#1C1917]">
                {lang === 'hi' ? 'नया आइटम जोड़ें' : 'Add Menu Item'}
              </h2>
              <button
                type="button"
                onClick={() => setShowAddItem(false)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-3 text-sm font-semibold"
              >
                <X className="h-4 w-4" />
                <span>{t('close', lang)}</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {formError && (
                <div className="rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-sm font-semibold text-[#B91C1C]">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  {lang === 'hi' ? 'नाम (English) *' : 'Item Name (English) *'}
                </label>
                <input
                  type="text"
                  required
                  value={itemNameEn}
                  onChange={(e) => setItemNameEn(e.target.value)}
                  placeholder="e.g. Dal Makhani"
                  className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  {lang === 'hi' ? 'नाम (हिन्दी)' : 'Item Name (Hindi)'}
                </label>
                <input
                  type="text"
                  value={itemNameHi}
                  onChange={(e) => setItemNameHi(e.target.value)}
                  placeholder="जैसे दाल मखनी"
                  className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-semibold text-[#1C1917]">
                  {lang === 'hi' ? 'कैटेगरी' : 'Category'}
                </label>
                <select
                  value={itemCategoryId}
                  onChange={(e) => setItemCategoryId(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border border-[#E7E5E4] bg-white px-3 text-base focus:border-[#C2410C] focus:outline-none"
                >
                  {(categories ?? []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {itemLabel(cat, lang)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-[#1C1917]">
                  {lang === 'hi' ? 'प्रकार' : 'Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setItemVeg(true)}
                    className={`min-h-[48px] rounded-xl border text-sm font-bold ${
                      itemVeg
                        ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#E7E5E4] bg-white text-[#57534E]'
                    }`}
                  >
                    {t('veg', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemVeg(false)}
                    className={`min-h-[48px] rounded-xl border text-sm font-bold ${
                      !itemVeg
                        ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                        : 'border-[#E7E5E4] bg-white text-[#57534E]'
                    }`}
                  >
                    {t('nonVeg', lang)}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-semibold text-[#1C1917]">
                    {lang === 'hi' ? 'साइज़ और दाम (₹)' : 'Variants & Price (₹)'}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftVariants((prev) => [...prev, { label: '', priceRupees: '' }])
                    }
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E7E5E4] px-2.5 text-xs font-semibold text-[#C2410C]"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{lang === 'hi' ? 'साइज़ जोड़ें' : 'Add Variant'}</span>
                  </button>
                </div>

                {draftVariants.map((dv, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={dv.label}
                      onChange={(e) =>
                        setDraftVariants((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                        )
                      }
                      placeholder="Half / Full / Regular"
                      className="min-h-[48px] flex-1 rounded-xl border border-[#E7E5E4] px-3 text-base focus:border-[#C2410C] focus:outline-none"
                    />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={dv.priceRupees}
                      onChange={(e) =>
                        setDraftVariants((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, priceRupees: e.target.value } : row
                          )
                        )
                      }
                      placeholder="₹"
                      className="min-h-[48px] w-28 rounded-xl border border-[#E7E5E4] px-3 text-base font-bold tabular-nums focus:border-[#C2410C] focus:outline-none"
                    />
                    {draftVariants.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftVariants((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="inline-flex min-h-[48px] items-center gap-1 rounded-xl border border-[#E7E5E4] px-2.5 text-xs font-semibold text-[#B91C1C]"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>{t('delete', lang)}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2 border-t border-[#E7E5E4] bg-[#FAFAF9] p-3">
              <button
                type="submit"
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#C2410C] px-4 text-base font-bold text-white hover:bg-[#9A3412]"
              >
                <Check className="h-5 w-5" />
                <span>{t('save', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddItem(false)}
                className="min-h-[48px] rounded-xl border border-[#E7E5E4] bg-white px-5 text-sm font-semibold text-[#1C1917]"
              >
                {t('cancel', lang)}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
