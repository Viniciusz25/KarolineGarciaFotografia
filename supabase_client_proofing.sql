-- ============================================================================
-- SISTEMA DE SELEÇÃO DE FOTOS PARA CLIENTES (ESTILO PIXIESET)
-- Execute este script 1 vez no SQL Editor do Supabase:
-- https://supabase.com/dashboard/project/qhaoibxvujwzadcglrpq/sql/new
-- ============================================================================

-- 1. Tabela de Galerias de Seleção (1 por cliente/ensaio)
CREATE TABLE IF NOT EXISTS public.client_galleries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  title text NOT NULL,
  client_name text NOT NULL,
  access_pin text, -- Senha opcional (ex: 1234)
  max_photos integer DEFAULT 30, -- Quantidade inclusa no pacote
  extra_photo_price numeric(10, 2), -- Valor opcional por foto extra
  status text DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'delivered')),
  client_notes text,
  submitted_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Tabela de Fotos de Prova da Galeria (mantém o nome original exato do arquivo!)
CREATE TABLE IF NOT EXISTS public.client_gallery_photos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  gallery_id uuid NOT NULL REFERENCES public.client_galleries(id) ON DELETE CASCADE,
  url text NOT NULL,
  original_filename text NOT NULL, -- Ex: IMG_4821.JPG / DSC09123.JPG
  is_selected boolean DEFAULT false NOT NULL,
  client_comment text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Índices para carregamento ultrarrápido
CREATE INDEX IF NOT EXISTS idx_client_gallery_photos_gallery_id
  ON public.client_gallery_photos(gallery_id);

-- 3. Habilitar Row Level Security (RLS)
ALTER TABLE public.client_galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_gallery_photos ENABLE ROW LEVEL SECURITY;

-- 4. Políticas de Acesso para client_galleries
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_galleries' AND policyname = 'Leitura pública de galerias por link'
  ) THEN
    CREATE POLICY "Leitura pública de galerias por link"
    ON public.client_galleries FOR SELECT
    USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_galleries' AND policyname = 'Cliente pode finalizar seleção'
  ) THEN
    CREATE POLICY "Cliente pode finalizar seleção"
    ON public.client_galleries FOR UPDATE
    USING (true)
    WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_galleries' AND policyname = 'Admin gerencia galerias'
  ) THEN
    CREATE POLICY "Admin gerencia galerias"
    ON public.client_galleries FOR ALL
    USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');
  END IF;
END $$;

-- 5. Políticas de Acesso para client_gallery_photos
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_gallery_photos' AND policyname = 'Leitura pública de fotos da galeria'
  ) THEN
    CREATE POLICY "Leitura pública de fotos da galeria"
    ON public.client_gallery_photos FOR SELECT
    USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_gallery_photos' AND policyname = 'Cliente pode marcar e comentar fotos'
  ) THEN
    CREATE POLICY "Cliente pode marcar e comentar fotos"
    ON public.client_gallery_photos FOR UPDATE
    USING (true)
    WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'client_gallery_photos' AND policyname = 'Admin gerencia fotos da galeria'
  ) THEN
    CREATE POLICY "Admin gerencia fotos da galeria"
    ON public.client_gallery_photos FOR ALL
    USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');
  END IF;
END $$;
