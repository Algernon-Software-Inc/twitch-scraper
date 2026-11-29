import { SPONSOR_CATEGORY_LABELS } from "@/lib/sponsors";
import type { SponsorCategory } from "@/lib/types";

type CategoryOption = { id: SponsorCategory; count: number };
type BrandOption = { id: string; name: string; count: number };

type Props = {
  value: string | null;
  any: number;
  categories: readonly CategoryOption[];
  brands: readonly BrandOption[];
  onChange: (value: string | null) => void;
};

export function SponsorFilter({ value, any, categories, brands, onChange }: Props) {
  return (
    <div className="field f-sponsor">
      <label htmlFor="sponsor-filter">Sponsor</label>
      <select id="sponsor-filter" className="input" value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Any sponsor</option>
        <option value="any">Has a sponsor ({any})</option>
        <optgroup label="Category">
          {categories.map((category) => (
            <option key={category.id} value={`category:${category.id}`}>
              {SPONSOR_CATEGORY_LABELS[category.id]} ({category.count})
            </option>
          ))}
        </optgroup>
        {brands.length > 0 && (
          <optgroup label="Brand">
            {brands.map((brand) => (
              <option key={brand.id} value={`brand:${brand.id}`}>
                {brand.name} ({brand.count})
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}
