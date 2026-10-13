ALTER TABLE public.homepage_blocks DROP CONSTRAINT IF EXISTS homepage_blocks_type_check;
ALTER TABLE public.homepage_blocks
  ADD CONSTRAINT homepage_blocks_type_check
  CHECK (type = ANY (ARRAY[
    'hero','banner','featured','bestsellers','new','flashsale',
    'testimonial','announcement','collections','newsletter',
    'trust_badges','recently_viewed','faq','stats','logo_strip'
  ]));