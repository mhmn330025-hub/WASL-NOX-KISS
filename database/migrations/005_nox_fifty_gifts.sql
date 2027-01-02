-- WASL NOX: expand the canonical gift catalog to 50 distinct gifts.
-- Preparation only. The listed prices are provisional placeholders, not user-approved final prices.
-- Keep every gift inactive until the final 50-gift NXC price list is explicitly approved.
ALTER TABLE nox_core.gift_catalog ADD COLUMN IF NOT EXISTS name text;
INSERT INTO nox_core.gift_catalog(gift_id, name, price_nxc, xp_value, icon_key, effect_style, active)
VALUES
  ('gift_bolt', 'شرارة البرق', 10, 15, 'zap', 'gold_spark', false),
  ('gift_heart', 'قلب المحبة', 20, 30, 'heart', 'heart_pulse', false),
  ('gift_rose', 'وردة حمراء', 30, 45, 'flower-2', 'rose_bloom', false),
  ('gift_crown', 'تاج نوكس', 50, 75, 'crown', 'royal_burst', false),
  ('gift_star', 'نجمة لامعة', 75, 110, 'star', 'star_shower', false),
  ('gift_coffee', 'فنجان السعادة', 100, 150, 'coffee', 'warm_glow', false),
  ('gift_rocket', 'صاروخ البث', 150, 220, 'rocket', 'meteor_flare', false),
  ('gift_balloons', 'بالونات فرح', 200, 300, 'balloon', 'balloon_rise', false),
  ('gift_music', 'نغمة حب', 250, 375, 'music', 'sound_wave', false),
  ('gift_teddy', 'دبدوب لطيف', 300, 450, 'toy-brick', 'teddy_hug', false),
  ('gift_sun', 'شمس مشرقة', 400, 600, 'sun', 'sun_rays', false),
  ('gift_diamond', 'ماسة القمة', 500, 750, 'gem', 'prism_nova', false),
  ('gift_moon', 'قمر مضيء', 750, 1100, 'moon', 'moon_glimmer', false),
  ('gift_fire', 'لهيب أسطوري', 1000, 1500, 'flame', 'firestorm', false),
  ('gift_butterfly', 'فراشة ملونة', 1500, 2250, 'bug', 'butterfly_dance', false),
  ('gift_cake', 'كعكة احتفال', 2000, 3000, 'cake', 'confetti_party', false),
  ('gift_unicorn', 'حصان سحري', 2500, 3750, 'sparkles', 'unicorn_magic', false),
  ('gift_car', 'سيارة فاخرة', 3000, 4500, 'car-front', 'speed_trail', false),
  ('gift_yacht', 'يخت الأحلام', 4000, 6000, 'ship', 'ocean_spark', false),
  ('gift_castle', 'قلعة الملوك', 5000, 7500, 'castle', 'royal_fireworks', false),
  ('gift_eagle', 'نسر ذهبي', 7500, 11000, 'bird', 'eagle_flight', false),
  ('gift_dragon', 'تنين ناري', 10000, 15000, 'dragon', 'dragon_breath', false),
  ('gift_treasure', 'كنز ثمين', 12500, 18750, 'treasure-chest', 'treasure_burst', false),
  ('gift_supercar', 'سيارة خارقة', 15000, 22500, 'car', 'nitro_flash', false),
  ('gift_planet', 'كوكب مضيء', 20000, 30000, 'earth', 'planet_orbit', false),
  ('gift_galaxy', 'مجرة كاملة', 25000, 37500, 'orbit', 'galaxy_spin', false),
  ('gift_phoenix', 'طائر العنقاء', 30000, 45000, 'flame-kindling', 'phoenix_rise', false),
  ('gift_diamond_ring', 'خاتم ألماس', 35000, 52500, 'gem', 'diamond_glint', false),
  ('gift_emerald', 'زمردة نادرة', 40000, 60000, 'gem', 'emerald_radiance', false),
  ('gift_private_jet', 'طائرة خاصة', 50000, 75000, 'plane', 'jet_streak', false),
  ('gift_palace', 'قصر ملكي', 60000, 90000, 'landmark', 'palace_glow', false),
  ('gift_gold_train', 'قطار الذهب', 75000, 112500, 'train-front', 'golden_rail', false),
  ('gift_world', 'العالم بين يديك', 90000, 135000, 'globe', 'world_reveal', false),
  ('gift_supernova', 'سوبر نوفا', 100000, 150000, 'sun-dim', 'supernova_blast', false),
  ('gift_space_station', 'محطة فضائية', 125000, 187500, 'satellite', 'orbital_bloom', false),
  ('gift_royal_fleet', 'أسطول الملوك', 150000, 225000, 'sailboat', 'fleet_arrival', false),
  ('gift_crystal_tower', 'برج الكريستال', 175000, 262500, 'tower-control', 'crystal_wave', false),
  ('gift_golden_throne', 'العرش الذهبي', 200000, 300000, 'armchair', 'throne_awakening', false),
  ('gift_meteor_rain', 'مطر الشهب', 225000, 337500, 'cloud-lightning', 'meteor_rain', false),
  ('gift_infinity', 'رمز اللانهاية', 250000, 375000, 'infinity', 'infinity_rings', false),
  ('gift_royal_crown', 'التاج الإمبراطوري', 275000, 412500, 'crown', 'imperial_aura', false),
  ('gift_ocean_kingdom', 'مملكة البحار', 300000, 450000, 'waves', 'ocean_kingdom', false),
  ('gift_sky_city', 'مدينة السماء', 325000, 487500, 'cloud', 'skyline_ascend', false),
  ('gift_time_portal', 'بوابة الزمن', 350000, 525000, 'clock', 'time_rift', false),
  ('gift_golden_phoenix', 'العنقاء الذهبية', 375000, 562500, 'feather', 'golden_phoenix', false),
  ('gift_cosmic_diamond', 'ألماسة كونية', 400000, 600000, 'gem', 'cosmic_prism', false),
  ('gift_mythic_dragon', 'التنين الأسطوري', 425000, 637500, 'drumstick', 'mythic_flame', false),
  ('gift_galactic_crown', 'تاج المجرة', 450000, 675000, 'crown', 'galactic_crown', false),
  ('gift_universe', 'الكون كله', 475000, 712500, 'stars', 'universe_expansion', false),
  ('gift_nox_legend', 'أسطورة نوكس', 500000, 750000, 'trophy', 'nox_legendary_arrival', false)
ON CONFLICT (gift_id) DO UPDATE SET name=EXCLUDED.name, price_nxc=EXCLUDED.price_nxc,
  xp_value=EXCLUDED.xp_value, icon_key=EXCLUDED.icon_key, effect_style=EXCLUDED.effect_style,
  active=false, updated_at=now();
ALTER TABLE nox_core.gift_catalog DROP CONSTRAINT IF EXISTS gift_catalog_name_check;
ALTER TABLE nox_core.gift_catalog ADD CONSTRAINT gift_catalog_name_check CHECK (name IS NOT NULL AND char_length(name) BETWEEN 1 AND 80);

UPDATE nox_core.gift_catalog SET active=false, updated_at=now()
WHERE gift_id NOT IN ('gift_bolt', 'gift_heart', 'gift_rose', 'gift_crown', 'gift_star', 'gift_coffee', 'gift_rocket', 'gift_balloons', 'gift_music', 'gift_teddy', 'gift_sun', 'gift_diamond', 'gift_moon', 'gift_fire', 'gift_butterfly', 'gift_cake', 'gift_unicorn', 'gift_car', 'gift_yacht', 'gift_castle', 'gift_eagle', 'gift_dragon', 'gift_treasure', 'gift_supercar', 'gift_planet', 'gift_galaxy', 'gift_phoenix', 'gift_diamond_ring', 'gift_emerald', 'gift_private_jet', 'gift_palace', 'gift_gold_train', 'gift_world', 'gift_supernova', 'gift_space_station', 'gift_royal_fleet', 'gift_crystal_tower', 'gift_golden_throne', 'gift_meteor_rain', 'gift_infinity', 'gift_royal_crown', 'gift_ocean_kingdom', 'gift_sky_city', 'gift_time_portal', 'gift_golden_phoenix', 'gift_cosmic_diamond', 'gift_mythic_dragon', 'gift_galactic_crown', 'gift_universe', 'gift_nox_legend') AND active=true;
CREATE OR REPLACE FUNCTION public.nox_get_gift_catalog()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, nox_core
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', gift_id, 'name', name, 'priceNxc', price_nxc, 'xpValue', xp_value,
    'iconKey', icon_key, 'effectStyle', effect_style, 'active', active, 'updatedAt', updated_at
  ) ORDER BY price_nxc, gift_id), '[]'::jsonb)
  FROM nox_core.gift_catalog WHERE active=true;
$$;
REVOKE ALL ON FUNCTION public.nox_get_gift_catalog() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nox_get_gift_catalog() TO service_role;
