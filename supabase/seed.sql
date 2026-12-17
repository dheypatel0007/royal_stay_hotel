-- ROYAL STAY HOTEL: Idempotent Structural Seed (Settings, Standard AC / Non-AC Room Types, 12 Floor-1 Rooms)
-- Zero sample customers, bookings, transactions, or expenses.

INSERT INTO public.hotel_settings (
  singleton_key,
  hotel_name,
  tagline,
  ac_room_price,
  non_ac_room_price,
  currency_symbol,
  currency_code,
  check_in_time,
  check_out_time,
  auto_confirm_online_bookings,
  online_booking_enabled
)
VALUES (
  true,
  'ROYAL STAY HOTEL',
  'Your Comfort, Our Royal Hospitality.',
  2400.00,
  1600.00,
  '₹',
  'INR',
  '12:00',
  '11:00',
  false,
  false
)
ON CONFLICT (singleton_key) DO NOTHING;

INSERT INTO public.room_types (code, name, ac_type, description, bed_type, max_adults, max_children, max_guests, base_price_per_night, amenities)
VALUES
  (
    'STANDARD_NON_AC',
    'Standard Non-AC Room',
    'Non-AC',
    'Well-appointed Ground/Floor-1 room with essential hospitality comforts, high-speed Wi-Fi, television, hot water, and private attached bathroom.',
    'Double',
    2,
    1,
    2,
    1600.00,
    ARRAY['Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']
  ),
  (
    'STANDARD_AC',
    'Standard AC Room',
    'AC',
    'Climate-controlled Floor-1 room featuring split air conditioning, high-speed Wi-Fi, television, hot water, and attached private bath.',
    'Double',
    2,
    1,
    2,
    2400.00,
    ARRAY['AC', 'Wi-Fi', 'TV', 'Hot Water', 'Attached Bathroom']
  )
ON CONFLICT (ac_type) DO NOTHING;

INSERT INTO public.rooms (room_type_id, room_number, floor, floor_name, room_type, ac_type, bed_type, price_per_night, max_guests, amenities)
SELECT
  rt.id,
  v.room_number,
  1,
  'Floor 1',
  'Standard Room',
  v.ac_type,
  'Double',
  rt.base_price_per_night,
  2,
  rt.amenities
FROM (VALUES
  ('101', 'Non-AC'),
  ('102', 'Non-AC'),
  ('103', 'AC'),
  ('104', 'AC'),
  ('105', 'AC'),
  ('106', 'AC'),
  ('107', 'AC'),
  ('108', 'AC'),
  ('109', 'AC'),
  ('110', 'AC'),
  ('111', 'AC'),
  ('112', 'AC')
) AS v(room_number, ac_type)
JOIN public.room_types rt ON rt.ac_type = v.ac_type
ON CONFLICT (room_number) DO NOTHING;
