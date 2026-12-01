"use client";

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import {
  Heart,
  Upload,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  FolderPlus,
  ArrowLeft,
  Download,
  Lock,
  Unlock,
  MessageSquare,
  Sparkles,
  FileText,
  Camera,
  RefreshCw,
} from "lucide-react";
import clsx from "clsx";

type ClientGallery = {
  id: string;
  title: string;
  client_name: string;
  access_pin: string | null;
  max_photos: number | null;
  extra_photo_price: number | null;
  status: "open" | "submitted" | "delivered";
  client_notes: string | null;
  submitted_at: string | null;
  created_at: string;
};

type ProofPhoto = {
  id: string;
  gallery_id: string;
  url: string;
  original_filename: string;
  is_selected: boolean;
  client_comment: string | null;
  created_at: string;
};

interface AdminProofingTabProps {
  showToast: (text: string, type?: "success" | "error") => void;
}

// Comprime a imagem para prova web leve (~90-130 KB) com marca d'água central
// preservando 100% o nome original do arquivo no banco de dados!
function compressProofImage(file: File): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 1280;
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);

        // Marca d'água diagonal suave no centro (proteção de prova)
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-Math.PI / 10);
        const fontSize = Math.max(20, Math.round(Math.min(w, h) * 0.042));
        ctx.font = `italic ${fontSize}px Georgia, "Times New Roman", serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 6;
        ctx.fillStyle = "rgba(255,255,255,0.34)";
        ctx.fillText("@karolinegarcia.fotografia", 0, 0);
        ctx.restore();

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            resolve(blob || file);
          },
          "image/jpeg",
          0.78
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

const SETUP_SQL = `CREATE TABLE IF NOT EXISTS public.client_galleries (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  title text NOT NULL,
  client_name text NOT NULL,
  access_pin text,
  max_photos integer DEFAULT 30,
  extra_photo_price numeric(10, 2),
  status text DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'delivered')),
  client_notes text,
  submitted_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.client_gallery_photos (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  gallery_id uuid NOT NULL REFERENCES public.client_galleries(id) ON DELETE CASCADE,
  url text NOT NULL,
  original_filename text NOT NULL,
  is_selected boolean DEFAULT false NOT NULL,
  client_comment text,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.client_galleries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_gallery_photos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Leitura pública galerias" ON public.client_galleries FOR SELECT USING (true);
CREATE POLICY "Cliente finaliza galeria" ON public.client_galleries FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY "Admin galerias" ON public.client_galleries FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "Leitura pública fotos prova" ON public.client_gallery_photos FOR SELECT USING (true);
CREATE POLICY "Cliente seleciona fotos" ON public.client_gallery_photos FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY "Admin fotos prova" ON public.client_gallery_photos FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');`;

export default function AdminProofingTab({ showToast }: AdminProofingTabProps) {
  const [galleries, setGalleries] = useState<ClientGallery[]>([]);
  const [photosCountMap, setPhotosCountMap] = useState<
    Record<string, { total: number; selected: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);

  // Create Gallery Form
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [accessPin, setAccessPin] = useState("");
  const [maxPhotos, setMaxPhotos] = useState("30");
  const [extraPrice, setExtraPrice] = useState("");
  const [creating, setCreating] = useState(false);

  // Opened Gallery Detail
  const [openedGallery, setOpenedGallery] = useState<ClientGallery | null>(null);
  const [galleryPhotos, setGalleryPhotos] = useState<ProofPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [viewFilter, setViewFilter] = useState<"all" | "selected">("all");

  // Upload Proof Photos
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchGalleries = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("client_galleries")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      if (
        error.message.includes("does not exist") ||
        error.code === "42P01" ||
        error.message.includes("schema cache")
      ) {
        setTableMissing(true);
      } else {
        showToast("Erro ao carregar galerias: " + error.message, "error");
      }
      setLoading(false);
      return;
    }

    setTableMissing(false);
    setGalleries((data || []) as ClientGallery[]);

    const { data: allPhotos } = await supabase
      .from("client_gallery_photos")
      .select("gallery_id, is_selected");

    if (allPhotos) {
      const map: Record<string, { total: number; selected: number }> = {};
      allPhotos.forEach((p: any) => {
        if (!map[p.gallery_id]) map[p.gallery_id] = { total: 0, selected: 0 };
        map[p.gallery_id].total += 1;
        if (p.is_selected) map[p.gallery_id].selected += 1;
      });
      setPhotosCountMap(map);
    }

    setLoading(false);
  }, [showToast]);

  useEffect(() => {
    fetchGalleries();
  }, [fetchGalleries]);

  const openGalleryDetail = async (g: ClientGallery) => {
    setOpenedGallery(g);
    setViewFilter("all");
    setLoadingPhotos(true);
    const { data } = await supabase
      .from("client_gallery_photos")
      .select("*")
      .eq("gallery_id", g.id)
      .order("original_filename", { ascending: true });
    if (data) setGalleryPhotos(data as ProofPhoto[]);
    setLoadingPhotos(false);
  };

  const handleCreateGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !clientName.trim()) return;
    setCreating(true);

    const { data, error } = await supabase
      .from("client_galleries")
      .insert([
        {
          title: title.trim(),
          client_name: clientName.trim(),
          access_pin: accessPin.trim() || null,
          max_photos: maxPhotos ? parseInt(maxPhotos, 10) : 0,
          extra_photo_price: extraPrice
            ? parseFloat(extraPrice.replace(",", "."))
            : null,
          status: "open",
        },
      ])
      .select()
      .single();

    setCreating(false);
    if (error) {
      showToast("Erro ao criar galeria: " + error.message, "error");
      return;
    }

    setTitle("");
    setClientName("");
    setAccessPin("");
    setMaxPhotos("30");
    setExtraPrice("");
    showToast("Galeria de seleção criada! Agora envie as fotos de prova.");
    await fetchGalleries();
    if (data) {
      openGalleryDetail(data as ClientGallery);
    }
  };

  const handleUploadProofPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openedGallery || uploadFiles.length === 0) return;

    setUploading(true);
    setUploadProgress({ current: 0, total: uploadFiles.length });

    let successCount = 0;
    try {
      for (let i = 0; i < uploadFiles.length; i++) {
        const rawFile = uploadFiles[i];
        const originalFilename = rawFile.name; // MANTÉM O NOME EXATO DO ARQUIVO ENVIADO!
        const compressedBlob = await compressProofImage(rawFile);

        const safeStorageName = `${Date.now()}-${Math.random()
          .toString(36)
          .substring(2, 8)}.jpg`;
        const filePath = `provas/${openedGallery.id}/${safeStorageName}`;

        const { error: upErr } = await supabase.storage
          .from("fotos")
          .upload(filePath, compressedBlob, { contentType: "image/jpeg" });
        if (upErr) throw upErr;

        const {
          data: { publicUrl },
        } = supabase.storage.from("fotos").getPublicUrl(filePath);

        const { error: dbErr } = await supabase
          .from("client_gallery_photos")
          .insert([
            {
              gallery_id: openedGallery.id,
              url: publicUrl,
              original_filename: originalFilename,
              is_selected: false,
            },
          ]);
        if (dbErr) throw dbErr;

        successCount++;
        setUploadProgress({ current: successCount, total: uploadFiles.length });
      }

      setUploadFiles([]);
      showToast(
        `${successCount} foto(s) de prova enviadas mantendo o nome original dos arquivos!`
      );
      await openGalleryDetail(openedGallery);
      await fetchGalleries();
    } catch (err: any) {
      showToast("Erro ao enviar fotos: " + err.message, "error");
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleDeleteGallery = async (g: ClientGallery) => {
    if (
      !window.confirm(
        `Excluir a galeria "${g.title}" e apagar TODAS as fotos de prova do servidor para liberar espaço?`
      )
    ) {
      return;
    }

    try {
      const { data: gPhotos } = await supabase
        .from("client_gallery_photos")
        .select("url")
        .eq("gallery_id", g.id);

      if (gPhotos && gPhotos.length > 0) {
        const paths = gPhotos
          .map((p: any) => p.url.split("/fotos/")[1])
          .filter(Boolean);
        for (let i = 0; i < paths.length; i += 50) {
          await supabase.storage.from("fotos").remove(paths.slice(i, i + 50));
        }
      }

      await supabase.from("client_galleries").delete().eq("id", g.id);
      if (openedGallery?.id === g.id) setOpenedGallery(null);
      showToast(`Galeria "${g.title}" removida e espaço liberado!`);
      fetchGalleries();
    } catch (err: any) {
      showToast("Erro ao excluir galeria: " + err.message, "error");
    }
  };

  const handleToggleGalleryStatus = async (
    g: ClientGallery,
    newStatus: "open" | "submitted" | "delivered"
  ) => {
    const { error } = await supabase
      .from("client_galleries")
      .update({ status: newStatus })
      .eq("id", g.id);
    if (!error) {
      const updated = { ...g, status: newStatus };
      setOpenedGallery(updated);
      setGalleries((prev) => prev.map((x) => (x.id === g.id ? updated : x)));
      showToast(
        newStatus === "open"
          ? "Galeria reaberta para o cliente alterar a seleção!"
          : newStatus === "delivered"
          ? "Galeria marcada como Entregue!"
          : "Status atualizado!"
      );
    }
  };

  const getGalleryShareUrl = (id: string) => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://karoline-garcia-fotografia.pages.dev";
    return `${origin}/selecao/?id=${id}`;
  };

  const copyClientInvite = (g: ClientGallery) => {
    const link = getGalleryShareUrl(g.id);
    const msg = `Olá, ${g.client_name}! ✨\nSua galeria de seleção do ensaio *${g.title}* está pronta!\n\nAcesse pelo link abaixo e clique no coração ❤️ nas fotos que você deseja para edição:\n${link}${
      g.access_pin ? `\n\n🔐 Senha de acesso: *${g.access_pin}*` : ""
    }${
      g.max_photos
        ? `\n📸 Fotos inclusas no seu pacote: *${g.max_photos} fotos*`
        : ""
    }\n\nAssim que terminar, clique em "Finalizar Seleção" no topo da página!`;

    navigator.clipboard.writeText(msg);
    setCopiedId(g.id);
    showToast("Convite com link e senha copiado! Agora é só colar no WhatsApp da cliente.");
    setTimeout(() => setCopiedId(null), 2500);
  };

  // =========================================================================
  // EXPORTAÇÃO DOS NOMES EXATOS DAS FOTOS ESCOLHIDAS PARA EDIÇÃO
  // =========================================================================
  const selectedPhotos = galleryPhotos.filter((p) => p.is_selected);

  const copyForLightroom = () => {
    if (selectedPhotos.length === 0) {
      showToast("Nenhuma foto selecionada ainda.", "error");
      return;
    }
    // Lightroom Classic -> Filtro de Texto -> Nome do arquivo -> Contém -> nomes separados por vírgula sem extensão
    const list = selectedPhotos
      .map((p) => p.original_filename.replace(/\.[^.]+$/, ""))
      .join(", ");
    navigator.clipboard.writeText(list);
    showToast(
      `${selectedPhotos.length} nomes copiados para o Lightroom! Cole no Filtro de Texto do Lightroom Classic.`
    );
  };

  const copyExactFilenames = () => {
    if (selectedPhotos.length === 0) {
      showToast("Nenhuma foto selecionada ainda.", "error");
      return;
    }
    const list = selectedPhotos.map((p) => p.original_filename).join("\n");
    navigator.clipboard.writeText(list);
    showToast(
      `Lista com ${selectedPhotos.length} nomes exatos de arquivos copiada!`
    );
  };

  const downloadSelectionTxt = () => {
    if (!openedGallery || selectedPhotos.length === 0) {
      showToast("Nenhuma foto selecionada ainda.", "error");
      return;
    }
    const maxP = openedGallery.max_photos || 0;
    const extras = maxP > 0 ? Math.max(0, selectedPhotos.length - maxP) : 0;

    const lines = [
      `======================================================`,
      `SELEÇÃO DE FOTOS PARA EDIÇÃO — KAROLINE GARCIA FOTOGRAFIA`,
      `======================================================`,
      `Ensaio: ${openedGallery.title}`,
      `Cliente: ${openedGallery.client_name}`,
      `Total escolhidas: ${selectedPhotos.length} foto(s)${
        maxP > 0 ? ` (Pacote: ${maxP} | Extras: ${extras})` : ""
      }`,
      openedGallery.client_notes
        ? `Observações gerais: ${openedGallery.client_notes}`
        : "",
      ``,
      `--- LISTA PARA LIGHTROOM CLASSIC (COPIAR E COLAR NO FILTRO) ---`,
      selectedPhotos
        .map((p) => p.original_filename.replace(/\.[^.]+$/, ""))
        .join(", "),
      ``,
      `--- LISTA COMPLETA DE ARQUIVOS ORIGINAIS (${selectedPhotos.length}) ---`,
      ...selectedPhotos.map(
        (p, idx) =>
          `${String(idx + 1).padStart(2, "0")}. ${p.original_filename}${
            p.client_comment ? `   [OBS: ${p.client_comment}]` : ""
          }`
      ),
    ].filter((l) => l !== undefined);

    const blob = new Blob([lines.join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `selecao-${openedGallery.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Arquivo .TXT com a lista de edição baixado!");
  };

  // Tela de ativação caso o SQL ainda não tenha sido rodado no Supabase
  if (tableMissing) {
    return (
      <div className="bg-white rounded-2xl border border-[#cba37b]/40 p-8 md:p-10 max-w-3xl mx-auto text-center shadow-sm space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#120f0e] text-[#cba37b] flex items-center justify-center">
          <Sparkles className="w-7 h-7" />
        </div>
        <h2 className="font-serif text-3xl text-[#2d2422]">
          Ativar Sistema de Seleção de Clientes (Estilo Pixieset)
        </h2>
        <p className="text-sm text-[#2d2422]/70 max-w-xl mx-auto leading-relaxed">
          Falta apenas 1 passo rápido: criar as duas tabelas de seleção no seu banco de dados Supabase. Clique no botão abaixo para copiar o código SQL automaticamente e abrir o SQL Editor do Supabase — depois basta colar (<code>Ctrl+V</code>) e clicar em <strong>Run</strong>!
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(SETUP_SQL);
              showToast("SQL copiado! Cole no SQL Editor do Supabase e clique em Run.");
              window.open(
                "https://supabase.com/dashboard/project/qhaoibxvujwzadcglrpq/sql/new",
                "_blank"
              );
            }}
            className="bg-[#120f0e] hover:bg-[#cba37b] hover:text-[#120f0e] text-white text-xs uppercase tracking-widest font-semibold px-6 py-4 rounded-xl transition-colors cursor-pointer"
          >
            1. Copiar SQL &amp; Abrir Supabase
          </button>
          <button
            type="button"
            onClick={fetchGalleries}
            className="border border-[#2d2422]/20 hover:border-[#cba37b] text-[#2d2422] text-xs uppercase tracking-widest font-medium px-6 py-4 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" /> 2. Já executei, atualizar
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISÃO INTERNA DE UMA GALERIA DE SELEÇÃO ABERTA
  // =========================================================================
  if (openedGallery) {
    const displayedPhotos =
      viewFilter === "selected" ? selectedPhotos : galleryPhotos;
    const maxP = openedGallery.max_photos || 0;
    const extraCount =
      maxP > 0 ? Math.max(0, selectedPhotos.length - maxP) : 0;

    return (
      <div className="space-y-6">
        {/* Cabeçalho da Galeria */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#2d2422]/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setOpenedGallery(null)}
              className="p-2.5 rounded-xl bg-[#f4ede8] hover:bg-[#cba37b] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={clsx(
                    "text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full font-bold",
                    openedGallery.status === "submitted"
                      ? "bg-emerald-100 text-emerald-800"
                      : openedGallery.status === "delivered"
                      ? "bg-blue-100 text-blue-800"
                      : "bg-amber-100 text-amber-800"
                  )}
                >
                  {openedGallery.status === "submitted"
                    ? "✓ Seleção Finalizada pelo Cliente"
                    : openedGallery.status === "delivered"
                    ? "★ Entregue"
                    : "⏳ Aguardando Seleção"}
                </span>
                {openedGallery.access_pin && (
                  <span className="text-[11px] bg-[#f4ede8] text-[#2d2422]/70 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                    <Lock className="w-3 h-3 text-[#cba37b]" /> Senha:{" "}
                    <strong>{openedGallery.access_pin}</strong>
                  </span>
                )}
              </div>
              <h2 className="font-serif text-2xl md:text-3xl text-[#2d2422] mt-1">
                {openedGallery.title}{" "}
                <span className="text-base font-sans font-normal text-[#2d2422]/55">
                  — {openedGallery.client_name}
                </span>
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => copyClientInvite(openedGallery)}
              className="text-xs bg-[#cba37b] hover:bg-[#120f0e] text-[#120f0e] hover:text-white font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
            >
              {copiedId === openedGallery.id ? (
                <Check className="w-4 h-4" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              Copiar Convite (WhatsApp)
            </button>
            <a
              href={getGalleryShareUrl(openedGallery.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs border border-[#2d2422]/15 hover:border-[#cba37b] px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Abrir como Cliente
            </a>
            {openedGallery.status === "submitted" && (
              <button
                type="button"
                onClick={() => handleToggleGalleryStatus(openedGallery, "open")}
                className="text-xs border border-[#2d2422]/15 hover:bg-[#f4ede8] px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer"
                title="Permitir que o cliente altere as fotos selecionadas"
              >
                <Unlock className="w-3.5 h-3.5" /> Reabrir Seleção
              </button>
            )}
          </div>
        </div>

        {/* PAINEL DE EXPORTAÇÃO DA LISTA DE NOMES PARA EDIÇÃO */}
        <div className="bg-[#120f0e] text-[#f4ede8] rounded-2xl p-6 border border-[#cba37b]/30 shadow-lg space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-[#cba37b] text-xs font-semibold uppercase tracking-widest mb-1">
                <FileText className="w-4 h-4" />
                <span>Lista de Arquivos Escolhidos para Edição</span>
              </div>
              <p className="text-sm text-white/80">
                <strong className="text-white text-lg">
                  {selectedPhotos.length}
                </strong>{" "}
                de {galleryPhotos.length} fotos selecionadas
                {maxP > 0 ? ` (pacote de ${maxP})` : ""}
                {extraCount > 0 && (
                  <span className="ml-2 bg-[#cba37b] text-[#120f0e] text-xs font-bold px-2.5 py-0.5 rounded-full">
                    +{extraCount} foto(s) extra(s)
                    {openedGallery.extra_photo_price
                      ? ` · R$ ${(
                          extraCount * Number(openedGallery.extra_photo_price)
                        )
                          .toFixed(2)
                          .replace(".", ",")}`
                      : ""}
                  </span>
                )}
              </p>
              {openedGallery.client_notes && (
                <p className="text-xs text-[#cba37b] mt-1.5 italic">
                  💬 Recado da cliente: &ldquo;{openedGallery.client_notes}&rdquo;
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={selectedPhotos.length === 0}
                onClick={copyForLightroom}
                className="bg-[#cba37b] hover:bg-white text-[#120f0e] text-xs font-semibold px-4 py-3 rounded-xl flex items-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
                title="Copia os nomes sem extensão separados por vírgula para colar direto no Filtro de Texto do Lightroom Classic"
              >
                <Copy className="w-4 h-4" /> Copiar para Lightroom
              </button>
              <button
                type="button"
                disabled={selectedPhotos.length === 0}
                onClick={copyExactFilenames}
                className="bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-medium px-4 py-3 rounded-xl flex items-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Copy className="w-4 h-4" /> Copiar Nomes (.JPG)
              </button>
              <button
                type="button"
                disabled={selectedPhotos.length === 0}
                onClick={downloadSelectionTxt}
                className="bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-medium px-4 py-3 rounded-xl flex items-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-4 h-4" /> Baixar Lista (.TXT)
              </button>
            </div>
          </div>

          {selectedPhotos.length > 0 && (
            <div className="bg-black/40 border border-white/10 rounded-xl p-3.5 max-h-32 overflow-y-auto font-mono text-xs text-white/80 leading-relaxed select-all">
              {selectedPhotos.map((p) => p.original_filename).join(", ")}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Upload de Fotos de Prova */}
          <div className="lg:col-span-1">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#2d2422]/10 sticky top-36 space-y-4">
              <h3 className="font-serif text-xl flex items-center gap-2">
                <Upload className="w-5 h-5 text-[#cba37b]" /> Enviar Fotos de Prova
              </h3>
              <p className="text-xs text-[#2d2422]/65 leading-relaxed">
                O sistema mantém <strong>o nome original exato</strong> de cada arquivo (ex: <code>IMG_4821.JPG</code>), reduz para ~100 KB (não lota o Supabase!) e aplica marca d&apos;água de proteção automaticamente.
              </p>

              <form onSubmit={handleUploadProofPhotos} className="space-y-4">
                <div className="border-2 border-dashed border-[#cba37b]/50 rounded-xl p-6 text-center hover:bg-[#fcfaf8] transition-colors cursor-pointer relative bg-[#f4ede8]/40">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    required
                    onChange={(e) =>
                      setUploadFiles(Array.from(e.target.files || []))
                    }
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  {uploadFiles.length > 0 ? (
                    <div className="text-[#2d2422] font-medium text-sm">
                      <span className="text-[#cba37b] font-bold">
                        {uploadFiles.length}
                      </span>{" "}
                      foto(s) pronta(s) para envio
                      <p className="text-[11px] text-[#2d2422]/50 truncate mt-1">
                        {uploadFiles.slice(0, 4).map((f) => f.name).join(", ")}
                        {uploadFiles.length > 4 ? "..." : ""}
                      </p>
                    </div>
                  ) : (
                    <div className="text-[#2d2422]/60 text-xs flex flex-col items-center py-2">
                      <Upload className="w-7 h-7 mb-2 text-[#cba37b]" />
                      <span className="font-medium text-sm text-[#2d2422]">
                        Selecione as fotos do ensaio
                      </span>
                      <span className="text-[11px] text-[#2d2422]/50 mt-1">
                        Pode selecionar 100+ fotos de uma vez!
                      </span>
                    </div>
                  )}
                </div>

                {uploading && uploadProgress && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-medium">
                      <span>Comprimindo e enviando...</span>
                      <span>
                        {uploadProgress.current} de {uploadProgress.total}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#f4ede8] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#cba37b] transition-all duration-300"
                        style={{
                          width: `${Math.round(
                            (uploadProgress.current / uploadProgress.total) * 100
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={uploading || uploadFiles.length === 0}
                  className="w-full bg-[#120f0e] hover:bg-[#cba37b] hover:text-[#120f0e] text-white py-3.5 rounded-xl font-medium uppercase tracking-widest text-xs transition-colors flex items-center justify-center disabled:opacity-50 cursor-pointer"
                >
                  {uploading ? (
                    <span className="flex items-center">
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                      Enviando ({uploadProgress?.current}/{uploadProgress?.total})
                    </span>
                  ) : (
                    `Enviar ${uploadFiles.length > 0 ? uploadFiles.length : ""} Foto(s) de Prova`
                  )}
                </button>
              </form>
            </div>
          </div>

          {/* Grade de Fotos da Galeria */}
          <div className="lg:col-span-2">
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-[#2d2422]/10 min-h-[420px]">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-6 pb-4 border-b border-[#2d2422]/10">
                <h3 className="font-serif text-xl">
                  Fotos na Galeria ({galleryPhotos.length})
                </h3>
                <div className="flex items-center gap-1.5 bg-[#f4ede8] p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setViewFilter("all")}
                    className={clsx(
                      "px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer",
                      viewFilter === "all"
                        ? "bg-[#120f0e] text-white"
                        : "text-[#2d2422]/70"
                    )}
                  >
                    Todas ({galleryPhotos.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewFilter("selected")}
                    className={clsx(
                      "px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer",
                      viewFilter === "selected"
                        ? "bg-[#cba37b] text-[#120f0e]"
                        : "text-[#2d2422]/70"
                    )}
                  >
                    <Heart className="w-3 h-3 fill-current" /> Escolhidas (
                    {selectedPhotos.length})
                  </button>
                </div>
              </div>

              {loadingPhotos ? (
                <div className="flex justify-center py-24">
                  <Loader2 className="w-8 h-8 animate-spin text-[#cba37b]" />
                </div>
              ) : displayedPhotos.length === 0 ? (
                <div className="text-center py-24 text-[#2d2422]/45">
                  <Camera className="w-10 h-10 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">
                    {viewFilter === "selected"
                      ? "O cliente ainda não marcou nenhuma foto."
                      : "Envie as fotos do ensaio no quadro ao lado."}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                  {displayedPhotos.map((p) => (
                    <div
                      key={p.id}
                      className={clsx(
                        "rounded-xl overflow-hidden border-2 bg-[#fcfaf8] flex flex-col",
                        p.is_selected
                          ? "border-[#cba37b] shadow-sm"
                          : "border-transparent"
                      )}
                    >
                      <div className="relative aspect-square bg-muted overflow-hidden">
                        <img
                          src={p.url}
                          alt={p.original_filename}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                        {p.is_selected && (
                          <span className="absolute top-2 right-2 bg-[#cba37b] text-[#120f0e] p-1.5 rounded-full shadow">
                            <Heart className="w-3.5 h-3.5 fill-current" />
                          </span>
                        )}
                      </div>
                      <div className="p-2 text-[10px] font-mono text-[#2d2422]/80 truncate bg-white border-t border-[#2d2422]/5">
                        {p.original_filename}
                      </div>
                      {p.client_comment && (
                        <div className="px-2 pb-2 bg-white text-[10px] text-[#9c7246] flex items-start gap-1 leading-snug">
                          <MessageSquare className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>{p.client_comment}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // LISTAGEM PRINCIPAL + CRIAR NOVA GALERIA DE SELEÇÃO
  // =========================================================================
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      {/* Formulário: Criar Nova Galeria de Seleção */}
      <section className="lg:col-span-1">
        <div className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-[#2d2422]/10 sticky top-36">
          <h2 className="font-serif text-2xl flex items-center text-[#2d2422] mb-2">
            <FolderPlus className="w-5 h-5 mr-3 text-[#cba37b]" />
            Nova Galeria de Seleção
          </h2>
          <p className="text-xs text-[#2d2422]/60 mb-6 leading-relaxed">
            Crie uma galeria privada estilo Pixieset para sua cliente escolher as fotos do ensaio.
          </p>

          <form onSubmit={handleCreateGallery} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                Nome do Ensaio *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Ensaio 15 Anos Sofia"
                className="w-full px-4 py-3 bg-[#f4ede8]/70 border border-[#2d2422]/15 rounded-lg focus:bg-white focus:border-[#cba37b] outline-none text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                Nome da Cliente *
              </label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex: Sofia Oliveira"
                className="w-full px-4 py-3 bg-[#f4ede8]/70 border border-[#2d2422]/15 rounded-lg focus:bg-white focus:border-[#cba37b] outline-none text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                  Fotos do Pacote
                </label>
                <input
                  type="number"
                  min={0}
                  value={maxPhotos}
                  onChange={(e) => setMaxPhotos(e.target.value)}
                  placeholder="30"
                  className="w-full px-3.5 py-3 bg-[#f4ede8]/70 border border-[#2d2422]/15 rounded-lg focus:bg-white focus:border-[#cba37b] outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                  Valor Foto Extra (R$)
                </label>
                <input
                  type="text"
                  value={extraPrice}
                  onChange={(e) => setExtraPrice(e.target.value)}
                  placeholder="Ex: 25,00"
                  className="w-full px-3.5 py-3 bg-[#f4ede8]/70 border border-[#2d2422]/15 rounded-lg focus:bg-white focus:border-[#cba37b] outline-none text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                Senha de Acesso (Opcional)
              </label>
              <input
                type="text"
                value={accessPin}
                onChange={(e) => setAccessPin(e.target.value)}
                placeholder="Ex: 1505 (deixe vazio para acesso direto)"
                className="w-full px-4 py-3 bg-[#f4ede8]/70 border border-[#2d2422]/15 rounded-lg focus:bg-white focus:border-[#cba37b] outline-none text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={creating || !title.trim() || !clientName.trim()}
              className="w-full bg-[#120f0e] text-white py-3.5 rounded-xl font-medium uppercase tracking-widest text-xs hover:bg-[#cba37b] hover:text-[#120f0e] transition-colors flex items-center justify-center disabled:opacity-50 mt-2 cursor-pointer"
            >
              {creating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Criar Galeria e Subir Fotos →"
              )}
            </button>
          </form>
        </div>
      </section>

      {/* Lista de Galerias de Clientes */}
      <section className="lg:col-span-2">
        <div className="bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-[#2d2422]/10 min-h-[520px]">
          <div className="flex items-center justify-between mb-6 pb-4 border-b border-[#2d2422]/10">
            <div>
              <h2 className="font-serif text-2xl text-[#2d2422]">
                Galerias de Seleção ({galleries.length})
              </h2>
              <p className="text-xs text-[#2d2422]/60 mt-0.5">
                Clique em uma galeria para subir fotos, copiar o link do cliente ou exportar a lista escolhida.
              </p>
            </div>
            <button
              type="button"
              onClick={fetchGalleries}
              className="text-xs text-[#2d2422]/60 hover:text-[#2d2422] p-2 rounded-lg hover:bg-[#f4ede8] cursor-pointer"
              title="Atualizar lista"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <div className="flex justify-center py-28">
              <Loader2 className="w-8 h-8 animate-spin text-[#cba37b]" />
            </div>
          ) : galleries.length === 0 ? (
            <div className="text-center py-24 text-[#2d2422]/45">
              <Heart className="w-12 h-12 mx-auto mb-3 opacity-25" />
              <p className="text-sm font-medium">
                Nenhuma galeria de seleção criada ainda.
              </p>
              <p className="text-xs mt-1">
                Crie a primeira ao lado para enviar o link de escolha para sua cliente!
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {galleries.map((g) => {
                const counts = photosCountMap[g.id] || { total: 0, selected: 0 };
                return (
                  <div
                    key={g.id}
                    className="border border-[#2d2422]/10 hover:border-[#cba37b]/60 rounded-2xl p-5 bg-[#fcfaf8] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div
                      onClick={() => openGalleryDetail(g)}
                      className="cursor-pointer flex-1 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={clsx(
                            "text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full font-bold",
                            g.status === "submitted"
                              ? "bg-emerald-100 text-emerald-800"
                              : g.status === "delivered"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-amber-100 text-amber-800"
                          )}
                        >
                          {g.status === "submitted"
                            ? "✓ Seleção Concluída"
                            : g.status === "delivered"
                            ? "★ Entregue"
                            : "⏳ Em Seleção"}
                        </span>
                        <span className="text-xs text-[#2d2422]/60 flex items-center gap-1">
                          <Heart className="w-3.5 h-3.5 text-[#cba37b] fill-[#cba37b]" />
                          <strong>{counts.selected}</strong>
                          {g.max_photos ? ` / ${g.max_photos}` : ""} selecionadas
                          {" · "}
                          {counts.total} fotos enviadas
                        </span>
                      </div>
                      <h3 className="font-serif text-xl text-[#2d2422]">
                        {g.title}
                      </h3>
                      <p className="text-xs text-[#2d2422]/60">
                        Cliente: <strong>{g.client_name}</strong>
                        {g.access_pin ? ` · Senha: ${g.access_pin}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openGalleryDetail(g)}
                        className="bg-[#120f0e] hover:bg-[#cba37b] hover:text-[#120f0e] text-white text-xs font-medium px-4 py-2.5 rounded-xl transition-colors cursor-pointer"
                      >
                        Abrir &amp; Ver Lista
                      </button>
                      <button
                        type="button"
                        onClick={() => copyClientInvite(g)}
                        className="border border-[#2d2422]/15 hover:border-[#cba37b] text-[#2d2422] text-xs font-medium px-3.5 py-2.5 rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                        title="Copiar mensagem pronta com link e senha para enviar no WhatsApp"
                      >
                        {copiedId === g.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#cba37b]" />
                        )}
                        Convite
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGallery(g)}
                        className="text-red-500/70 hover:text-red-600 hover:bg-red-50 p-2.5 rounded-xl transition-colors cursor-pointer"
                        title="Excluir galeria e apagar fotos de prova"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
