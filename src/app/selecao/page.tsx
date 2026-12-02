"use client";

import { useEffect, useState, useCallback, useRef, Suspense } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { motion, AnimatePresence } from "framer-motion";
import {
  Heart,
  Lock,
  Loader2,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Send,
  Sparkles,
  Filter,
  Camera,
  Check,
  AlertCircle,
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

function SelecaoContent() {
  const searchParams = useSearchParams();
  const galleryId = searchParams.get("id");

  const [gallery, setGallery] = useState<ClientGallery | null>(null);
  const [photos, setPhotos] = useState<ProofPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // PIN Auth
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);

  // Filtering & Lightbox
  const [filterMode, setFilterMode] = useState<"all" | "selected" | "unselected">("all");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const touchStartX = useRef<number | null>(null);

  // Submit Modal
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [clientNotes, setClientNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    if (!galleryId) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    const loadGallery = async () => {
      const [gRes, pRes] = await Promise.all([
        supabase
          .from("client_galleries")
          .select("*")
          .eq("id", galleryId)
          .single(),
        supabase
          .from("client_gallery_photos")
          .select("*")
          .eq("gallery_id", galleryId)
          .order("original_filename", { ascending: true }),
      ]);

      if (gRes.error || !gRes.data) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      const gData = gRes.data as ClientGallery;
      setGallery(gData);
      setClientNotes(gData.client_notes || "");

      // Se não tem senha ou já destravou nessa sessão
      if (!gData.access_pin || gData.access_pin.trim() === "") {
        setIsUnlocked(true);
      } else if (
        typeof window !== "undefined" &&
        sessionStorage.getItem(`gallery_unlocked_${gData.id}`) === "true"
      ) {
        setIsUnlocked(true);
      }

      if (pRes.data) {
        setPhotos(pRes.data as ProofPhoto[]);
      }
      setLoading(false);
    };

    loadGallery();
  }, [galleryId]);

  const selectedPhotos = photos.filter((p) => p.is_selected);
  const selectedCount = selectedPhotos.length;
  const maxPhotos = gallery?.max_photos || 0;
  const extraCount = maxPhotos > 0 ? Math.max(0, selectedCount - maxPhotos) : 0;
  const isLockedSubmitted =
    gallery?.status === "submitted" || gallery?.status === "delivered";

  const filteredPhotos = photos.filter((p) => {
    if (filterMode === "selected") return p.is_selected;
    if (filterMode === "unselected") return !p.is_selected;
    return true;
  });

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gallery) return;
    if (pinInput.trim().toLowerCase() === (gallery.access_pin || "").trim().toLowerCase()) {
      setIsUnlocked(true);
      setPinError(false);
      if (typeof window !== "undefined") {
        sessionStorage.setItem(`gallery_unlocked_${gallery.id}`, "true");
      }
    } else {
      setPinError(true);
    }
  };

  const toggleSelectPhoto = async (photo: ProofPhoto, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isLockedSubmitted) {
      showToast("Sua seleção já foi finalizada! Fale com a Karoline para alterar.");
      return;
    }

    const nextState = !photo.is_selected;
    // Optimistic UI update
    setPhotos((prev) =>
      prev.map((p) => (p.id === photo.id ? { ...p, is_selected: nextState } : p))
    );

    const { error } = await supabase
      .from("client_gallery_photos")
      .update({ is_selected: nextState })
      .eq("id", photo.id);

    if (error) {
      // Revert on error
      setPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, is_selected: !nextState } : p))
      );
      showToast("Erro ao salvar escolha. Tente novamente.");
    }
  };

  const openLightbox = (idx: number) => {
    setLightboxIndex(idx);
    setCommentDraft(filteredPhotos[idx]?.client_comment || "");
    document.body.style.overflow = "hidden";
  };

  const closeLightbox = useCallback(() => {
    setLightboxIndex(null);
    document.body.style.overflow = "auto";
  }, []);

  const nextPhoto = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (filteredPhotos.length === 0) return;
      setLightboxIndex((prev) => {
        const nextIdx = prev === null ? 0 : (prev + 1) % filteredPhotos.length;
        setCommentDraft(filteredPhotos[nextIdx]?.client_comment || "");
        return nextIdx;
      });
    },
    [filteredPhotos]
  );

  const prevPhoto = useCallback(
    (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      if (filteredPhotos.length === 0) return;
      setLightboxIndex((prev) => {
        const nextIdx =
          prev === null
            ? 0
            : (prev - 1 + filteredPhotos.length) % filteredPhotos.length;
        setCommentDraft(filteredPhotos[nextIdx]?.client_comment || "");
        return nextIdx;
      });
    },
    [filteredPhotos]
  );

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowRight") nextPhoto();
      else if (e.key === "ArrowLeft") prevPhoto();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [lightboxIndex, closeLightbox, nextPhoto, prevPhoto]);

  const handleSaveComment = async (photo: ProofPhoto) => {
    if (isLockedSubmitted) return;
    setSavingComment(true);
    const trimmed = commentDraft.trim() || null;
    const { error } = await supabase
      .from("client_gallery_photos")
      .update({ client_comment: trimmed })
      .eq("id", photo.id);

    if (!error) {
      setPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, client_comment: trimmed } : p))
      );
      showToast("Observação salva nesta foto!");
    }
    setSavingComment(false);
  };

  const handleFinalizeSelection = async () => {
    if (!gallery) return;
    if (selectedCount === 0) {
      showToast("Selecione pelo menos 1 foto antes de finalizar.");
      return;
    }

    setSubmitting(true);
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from("client_galleries")
      .update({
        status: "submitted",
        client_notes: clientNotes.trim() || null,
        submitted_at: nowIso,
      })
      .eq("id", gallery.id);

    if (!error) {
      setGallery({
        ...gallery,
        status: "submitted",
        client_notes: clientNotes.trim() || null,
        submitted_at: nowIso,
      });
      setShowSubmitModal(false);
      showToast("Seleção enviada com sucesso para Karoline Garcia!");
    } else {
      showToast("Erro ao finalizar seleção. Tente novamente.");
    }
    setSubmitting(false);
  };

  const buildWhatsAppNotifyUrl = () => {
    if (!gallery) return "#";
    const namesList = selectedPhotos.map((p) => p.original_filename).join(", ");
    const lines = [
      `Olá, Karoline! Finalizei a seleção de fotos do ensaio *${gallery.title}* (${gallery.client_name}).`,
      `*Total selecionadas:* ${selectedCount} foto(s)${
        maxPhotos > 0 ? ` (pacote de ${maxPhotos})` : ""
      }${extraCount > 0 ? ` — *${extraCount} foto(s) extra(s)*` : ""}.`,
      clientNotes.trim() ? `*Observações:* ${clientNotes.trim()}` : "",
      "",
      `*Arquivos escolhidos:*`,
      namesList.length > 900 ? `${namesList.slice(0, 900)}... (lista completa no painel)` : namesList,
    ].filter(Boolean);
    return `https://wa.me/5511922880601?text=${encodeURIComponent(lines.join("\n"))}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#120f0e] flex flex-col items-center justify-center text-[#f4ede8] gap-4">
        <Loader2 className="w-8 h-8 animate-spin text-[#cba37b]" />
        <p className="text-xs uppercase tracking-[0.3em] text-white/50">
          Carregando galeria...
        </p>
      </div>
    );
  }

  if (notFound || !gallery) {
    return (
      <div className="min-h-screen bg-[#120f0e] text-[#f4ede8] flex flex-col items-center justify-center px-6 text-center">
        <div className="w-16 h-16 rounded-full border border-[#cba37b]/40 flex items-center justify-center text-[#cba37b] font-serif text-2xl mb-6">
          KG
        </div>
        <h1 className="font-serif text-3xl mb-3">Galeria não encontrada</h1>
        <p className="text-white/60 text-sm max-w-md mb-8 font-light">
          Verifique se o link enviado pela fotógrafa está completo ou se o prazo desta galeria já foi encerrado.
        </p>
        <Link
          href="/"
          className="text-xs uppercase tracking-widest bg-[#cba37b] text-[#120f0e] font-semibold px-7 py-3.5 rounded-full hover:bg-white transition-colors"
        >
          Ir para o Site Principal
        </Link>
      </div>
    );
  }

  // Tela de Senha (PIN) estilo Pixieset
  if (!isUnlocked) {
    const coverPhoto = photos[0]?.url;
    return (
      <div className="min-h-screen bg-[#120f0e] text-[#f4ede8] relative flex items-center justify-center p-6 overflow-hidden">
        {coverPhoto && (
          <img
            src={coverPhoto}
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-20 blur-md scale-105"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-[#120f0e]/85 to-[#120f0e]" />

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative z-10 w-full max-w-md bg-[#1a1715]/90 backdrop-blur-xl border border-[#cba37b]/25 rounded-2xl p-8 md:p-10 text-center shadow-2xl"
        >
          <div className="w-14 h-14 mx-auto mb-5 rounded-full border border-[#cba37b]/40 flex items-center justify-center text-[#cba37b] font-serif text-2xl">
            KG
          </div>
          <span className="text-[10px] uppercase tracking-[0.35em] text-[#cba37b] block mb-2">
            Galeria Privada de Seleção
          </span>
          <h1 className="font-serif text-3xl text-white mb-1">{gallery.title}</h1>
          <p className="text-xs text-white/60 mb-8">
            Olá, <strong className="text-white/90">{gallery.client_name}</strong>! Digite a senha de acesso para escolher suas fotos favoritas.
          </p>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div className="relative">
              <Lock className="w-4 h-4 text-white/40 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError(false);
                }}
                placeholder="Digite a senha da galeria"
                required
                className="w-full pl-11 pr-4 py-3.5 bg-black/30 border border-white/15 focus:border-[#cba37b] rounded-xl text-sm text-white outline-none text-center tracking-widest"
              />
            </div>

            {pinError && (
              <p className="text-xs text-red-400 flex items-center justify-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" /> Senha incorreta. Tente novamente.
              </p>
            )}

            <button
              type="submit"
              className="w-full bg-[#cba37b] hover:bg-white text-[#120f0e] font-semibold text-xs uppercase tracking-[0.2em] py-4 rounded-xl transition-colors cursor-pointer shadow-lg"
            >
              Entrar na Galeria
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#f7f4f0] text-[#2d2422] font-sans pb-28"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* TOAST */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[120] bg-[#120f0e] text-[#f4ede8] border border-[#cba37b]/40 px-5 py-3 rounded-full shadow-2xl text-xs font-medium flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4 text-[#cba37b]" />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* HEADER FIXO ESTILO PIXIESET */}
      <header className="sticky top-0 z-40 bg-[#120f0e]/95 backdrop-blur-md text-[#f4ede8] border-b border-[#cba37b]/20 shadow-lg">
        <div className="max-w-[1440px] mx-auto px-4 md:px-10 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-9 h-9 rounded-full border border-[#cba37b]/40 flex items-center justify-center text-[#cba37b] font-serif text-sm shrink-0">
              KG
            </div>
            <div>
              <h1 className="font-serif text-lg md:text-xl leading-tight text-white">
                {gallery.title}
              </h1>
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/55">
                {gallery.client_name} · {photos.length} fotos disponíveis
              </p>
            </div>
          </div>

          {/* Contador + Botão Finalizar */}
          <div className="flex items-center gap-3 ml-auto">
            <div className="bg-white/5 border border-white/10 px-3.5 py-2 rounded-xl flex items-center gap-2">
              <Heart
                className={clsx(
                  "w-4 h-4 transition-colors",
                  selectedCount > 0 ? "text-[#cba37b] fill-[#cba37b]" : "text-white/40"
                )}
              />
              <div className="text-xs">
                <span className="font-bold text-white">{selectedCount}</span>
                {maxPhotos > 0 ? (
                  <span className="text-white/60"> / {maxPhotos} do pacote</span>
                ) : (
                  <span className="text-white/60"> selecionadas</span>
                )}
                {extraCount > 0 && (
                  <span className="ml-2 text-[10px] bg-[#cba37b]/20 text-[#cba37b] px-2 py-0.5 rounded-full font-semibold">
                    +{extraCount} extra{extraCount > 1 ? "s" : ""}
                  </span>
                )}
              </div>
            </div>

            {isLockedSubmitted ? (
              <a
                href={buildWhatsAppNotifyUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] uppercase tracking-wider font-semibold px-4 py-2.5 rounded-xl flex items-center gap-2 transition-colors shadow"
              >
                <CheckCircle2 className="w-4 h-4" />
                Seleção Enviada · Avisar no WhatsApp
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setShowSubmitModal(true)}
                disabled={selectedCount === 0}
                className="bg-[#cba37b] hover:bg-white text-[#120f0e] text-[11px] uppercase tracking-widest font-semibold px-5 py-2.5 rounded-xl flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-40 shadow"
              >
                <Send className="w-3.5 h-3.5" />
                Finalizar Seleção
              </button>
            )}
          </div>
        </div>
      </header>

      {/* BANNER DE INSTRUÇÕES / STATUS */}
      <section className="max-w-[1440px] mx-auto px-4 md:px-10 pt-8 pb-6">
        {isLockedSubmitted ? (
          <div className="bg-emerald-950/10 border border-emerald-700/25 rounded-2xl p-5 md:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-serif text-xl text-emerald-950">
                  Seleção enviada com sucesso!
                </h2>
                <p className="text-xs md:text-sm text-emerald-900/75 mt-0.5">
                  Você escolheu <strong>{selectedCount} foto(s)</strong>
                  {extraCount > 0 ? ` (${extraCount} foto(s) extra(s))` : ""}. A Karoline já recebeu a lista com os nomes exatos dos arquivos para iniciar a edição!
                </p>
              </div>
            </div>
            <a
              href={buildWhatsAppNotifyUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-[#120f0e] hover:bg-[#cba37b] hover:text-[#120f0e] text-white text-xs uppercase tracking-widest font-medium px-5 py-3 rounded-xl transition-colors shrink-0"
            >
              Confirmar pelo WhatsApp →
            </a>
          </div>
        ) : (
          <div className="bg-white border border-[#2d2422]/10 rounded-2xl p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-[#cba37b] font-semibold mb-1">
                Como escolher suas fotos
              </p>
              <p className="text-xs md:text-sm text-[#2d2422]/75 leading-relaxed">
                Clique no ícone de <strong>coração ❤️</strong> nas fotos que você deseja para edição (ou clique na foto para ampliar). Suas escolhas são salvas automaticamente!
                {gallery.extra_photo_price && maxPhotos > 0 ? (
                  <>
                    {" "}
                    Seu pacote inclui <strong>{maxPhotos} fotos</strong> (foto extra: R${" "}
                    {Number(gallery.extra_photo_price).toFixed(2).replace(".", ",")}).
                  </>
                ) : null}
              </p>
            </div>

            {/* Filtros */}
            <div className="flex items-center gap-1.5 bg-[#f4ede8] p-1 rounded-xl shrink-0 self-start md:self-center">
              <button
                type="button"
                onClick={() => setFilterMode("all")}
                className={clsx(
                  "px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                  filterMode === "all"
                    ? "bg-[#120f0e] text-white shadow-sm"
                    : "text-[#2d2422]/70 hover:text-[#2d2422]"
                )}
              >
                Todas ({photos.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("selected")}
                className={clsx(
                  "px-3.5 py-2 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer",
                  filterMode === "selected"
                    ? "bg-[#cba37b] text-[#120f0e] shadow-sm"
                    : "text-[#2d2422]/70 hover:text-[#2d2422]"
                )}
              >
                <Heart className="w-3.5 h-3.5 fill-current" /> Escolhidas ({selectedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode("unselected")}
                className={clsx(
                  "px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                  filterMode === "unselected"
                    ? "bg-[#120f0e] text-white shadow-sm"
                    : "text-[#2d2422]/70 hover:text-[#2d2422]"
                )}
              >
                Restantes ({photos.length - selectedCount})
              </button>
            </div>
          </div>
        )}
      </section>

      {/* GRADE DE FOTOS ESTILO PIXIESET */}
      <main className="max-w-[1440px] mx-auto px-4 md:px-10">
        {filteredPhotos.length === 0 ? (
          <div className="text-center py-28 bg-white rounded-2xl border border-[#2d2422]/10">
            <Camera className="w-10 h-10 mx-auto text-[#cba37b]/40 mb-3" />
            <p className="text-sm text-[#2d2422]/60">
              {filterMode === "selected"
                ? "Você ainda não selecionou nenhuma foto."
                : "Nenhuma foto encontrada neste filtro."}
            </p>
          </div>
        ) : (
          <div className="columns-2 sm:columns-3 lg:columns-4 xl:columns-5 gap-3.5 space-y-3.5">
            {filteredPhotos.map((photo, idx) => (
              <div
                key={photo.id}
                onClick={() => openLightbox(idx)}
                className={clsx(
                  "break-inside-avoid group relative rounded-xl overflow-hidden bg-white shadow-sm cursor-pointer border-2 transition-all",
                  photo.is_selected
                    ? "border-[#cba37b] ring-2 ring-[#cba37b]/30"
                    : "border-transparent hover:border-[#2d2422]/15"
                )}
              >
                <div className="relative w-full overflow-hidden bg-[#ebe5de]">
                  <img
                    src={photo.url}
                    alt={photo.original_filename}
                    loading="lazy"
                    draggable={false}
                    className="w-full h-auto object-cover select-none transition-transform duration-500 group-hover:scale-[1.03]"
                  />

                  {/* Marca d'água visual extra de proteção */}
                  <span className="pointer-events-none select-none absolute inset-0 flex items-center justify-center text-white/25 font-serif italic text-sm md:text-base tracking-widest -rotate-12 drop-shadow">
                    @karolinegarcia.fotografia
                  </span>

                  {/* Botão Coração (Selecionar) */}
                  <button
                    type="button"
                    onClick={(e) => toggleSelectPhoto(photo, e)}
                    aria-label={
                      photo.is_selected ? "Remover seleção" : "Selecionar foto"
                    }
                    className={clsx(
                      "absolute top-2.5 right-2.5 w-9 h-9 rounded-full flex items-center justify-center transition-all shadow-md cursor-pointer z-20",
                      photo.is_selected
                        ? "bg-[#cba37b] text-[#120f0e] scale-105"
                        : "bg-black/45 text-white hover:bg-black/75 backdrop-blur-sm"
                    )}
                  >
                    <Heart
                      className={clsx(
                        "w-4 h-4",
                        photo.is_selected && "fill-current"
                      )}
                    />
                  </button>

                  {photo.client_comment && (
                    <span
                      className="absolute top-2.5 left-2.5 bg-black/60 backdrop-blur-sm text-white p-1.5 rounded-full z-20"
                      title={photo.client_comment}
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#cba37b]" />
                    </span>
                  )}
                </div>

                {/* Rodapé com o Nome Original do Arquivo */}
                <div
                  className={clsx(
                    "px-3 py-2 flex items-center justify-between gap-2 text-[11px]",
                    photo.is_selected
                      ? "bg-[#cba37b]/15 text-[#2d2422] font-semibold"
                      : "bg-white text-[#2d2422]/65"
                  )}
                >
                  <span className="truncate font-mono text-[10px]">
                    {photo.original_filename}
                  </span>
                  {photo.is_selected && (
                    <span className="text-[9px] uppercase tracking-wider text-[#9c7246] flex items-center gap-0.5 shrink-0">
                      <Check className="w-3 h-3" /> Escolhida
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* LIGHTBOX EM TELA CHEIA + MODAL DE CONFIRMAÇÃO (PORTAL NO BODY PARA CENTRALIZAR SEMPRE NA TELA DO CELULAR) */}
      {typeof document !== "undefined" &&
        createPortal(
          <>
            <AnimatePresence>
              {lightboxIndex !== null && filteredPhotos[lightboxIndex] && (() => {
                const current = filteredPhotos[lightboxIndex];
                return (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 h-[100dvh] w-screen z-[100] bg-black/95 backdrop-blur-md flex flex-col items-center justify-between p-4 md:p-8 overflow-hidden"
                    onClick={closeLightbox}
                    onTouchStart={(e) => {
                      touchStartX.current = e.touches[0].clientX;
                    }}
                    onTouchEnd={(e) => {
                      if (touchStartX.current === null) return;
                      const delta = e.changedTouches[0].clientX - touchStartX.current;
                      if (Math.abs(delta) > 45) {
                        if (delta < 0) nextPhoto();
                        else prevPhoto();
                      }
                      touchStartX.current = null;
                    }}
                  >
                    {/* Topo do Lightbox */}
                    <div
                      className="w-full max-w-6xl flex items-center justify-between gap-2 z-50 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-white/80 text-[11px] font-mono bg-white/10 px-3 py-1.5 rounded-full truncate max-w-[140px] sm:max-w-xs">
                          {current.original_filename}
                        </span>
                        <span className="text-white/50 text-xs shrink-0">
                          {lightboxIndex + 1}/{filteredPhotos.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => toggleSelectPhoto(current, e)}
                          className={clsx(
                            "px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer",
                            current.is_selected
                              ? "bg-[#cba37b] text-[#120f0e]"
                              : "bg-white/10 text-white hover:bg-white/20 border border-white/15"
                          )}
                        >
                          <Heart
                            className={clsx(
                              "w-4 h-4",
                              current.is_selected && "fill-current"
                            )}
                          />
                          <span className="hidden sm:inline">
                            {current.is_selected ? "Selecionada" : "Selecionar Foto"}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={closeLightbox}
                          className="bg-white/10 hover:bg-white/20 text-white p-2 rounded-full cursor-pointer"
                          aria-label="Fechar"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    {/* Setas */}
                    {filteredPhotos.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={prevPhoto}
                          className="absolute left-2 md:left-6 top-1/2 -translate-y-1/2 bg-black/50 hover:bg-black/80 text-white p-2.5 md:p-3 rounded-full border border-white/15 cursor-pointer z-50"
                        >
                          <ChevronLeft className="w-5 h-5 md:w-6 md:h-6" />
                        </button>
                        <button
                          type="button"
                          onClick={nextPhoto}
                          className="absolute right-2 md:right-6 top-1/2 -translate-y-1/2 bg-black/50 hover:bg-black/80 text-white p-2.5 md:p-3 rounded-full border border-white/15 cursor-pointer z-50"
                        >
                          <ChevronRight className="w-5 h-5 md:w-6 md:h-6" />
                        </button>
                      </>
                    )}

                    {/* Imagem Ampliada */}
                    <div
                      className="relative flex-1 min-h-0 w-full flex items-center justify-center my-3 overflow-hidden"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <img
                        src={current.url}
                        alt={current.original_filename}
                        draggable={false}
                        className="max-w-full max-h-full object-contain rounded-lg select-none shadow-2xl"
                      />
                      <span className="pointer-events-none select-none absolute text-white/25 font-serif italic text-xl md:text-3xl tracking-widest -rotate-12">
                        @karolinegarcia.fotografia
                      </span>
                    </div>

                    {/* Campo de Observação na Foto */}
                    {!isLockedSubmitted && (
                      <div
                        className="w-full max-w-xl flex items-center gap-2 bg-white/10 backdrop-blur-md border border-white/15 rounded-xl p-2 z-50 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <MessageSquare className="w-4 h-4 text-[#cba37b] ml-2 shrink-0" />
                        <input
                          type="text"
                          value={commentDraft}
                          onChange={(e) => setCommentDraft(e.target.value)}
                          placeholder="Observação nesta foto? (ex: quero em P&B)"
                          className="flex-1 bg-transparent text-xs text-white placeholder:text-white/45 outline-none px-1 min-w-0"
                        />
                        <button
                          type="button"
                          disabled={savingComment}
                          onClick={() => handleSaveComment(current)}
                          className="bg-[#cba37b] hover:bg-white text-[#120f0e] text-[11px] font-semibold px-3.5 py-2 rounded-lg transition-colors cursor-pointer shrink-0"
                        >
                          {savingComment ? "..." : "Salvar"}
                        </button>
                      </div>
                    )}
                  </motion.div>
                );
              })()}
            </AnimatePresence>

            {/* MODAL DE CONFIRMAÇÃO FINAL */}
            <AnimatePresence>
              {showSubmitModal && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 h-[100dvh] w-screen z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                  onClick={() => setShowSubmitModal(false)}
                >
                  <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white rounded-2xl max-w-lg w-full p-6 md:p-8 shadow-2xl border border-[#2d2422]/10 space-y-5 my-auto"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-[10px] uppercase tracking-[0.3em] text-[#cba37b] font-semibold">
                          Confirmar Envio
                        </span>
                        <h2 className="font-serif text-2xl text-[#2d2422] mt-1">
                          Finalizar Seleção de Fotos
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSubmitModal(false)}
                        className="text-[#2d2422]/40 hover:text-[#2d2422] p-1 cursor-pointer"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>

                    <div className="bg-[#f4ede8] rounded-xl p-4 space-y-1.5 text-sm">
                      <div className="flex justify-between">
                        <span className="text-[#2d2422]/70">Fotos selecionadas:</span>
                        <strong className="text-[#2d2422]">{selectedCount} foto(s)</strong>
                      </div>
                      {maxPhotos > 0 && (
                        <div className="flex justify-between">
                          <span className="text-[#2d2422]/70">Inclusas no pacote:</span>
                          <span>{maxPhotos} foto(s)</span>
                        </div>
                      )}
                      {extraCount > 0 && (
                        <div className="flex justify-between text-[#9c7246] font-semibold pt-1 border-t border-[#2d2422]/10">
                          <span>Fotos extras selecionadas:</span>
                          <span>
                            +{extraCount} foto(s)
                            {gallery.extra_photo_price
                              ? ` (R$ ${(extraCount * Number(gallery.extra_photo_price))
                                  .toFixed(2)
                                  .replace(".", ",")})`
                              : ""}
                          </span>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#2d2422]/80 mb-1.5">
                        Observações gerais para a Karoline (opcional)
                      </label>
                      <textarea
                        rows={3}
                        value={clientNotes}
                        onChange={(e) => setClientNotes(e.target.value)}
                        placeholder="Ex: Adorei o ensaio! Gostaria de tons bem naturais..."
                        className="w-full px-3.5 py-2.5 bg-[#f4ede8]/60 border border-[#2d2422]/15 rounded-xl text-sm outline-none focus:border-[#cba37b]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowSubmitModal(false)}
                        className="px-4 py-3 rounded-xl text-xs font-medium text-[#2d2422]/70 hover:bg-[#f4ede8] cursor-pointer"
                      >
                        Revisar Fotos
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleFinalizeSelection}
                        className="bg-[#120f0e] hover:bg-[#cba37b] hover:text-[#120f0e] text-white px-5 py-3 rounded-xl text-xs uppercase tracking-widest font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        Confirmar e Enviar
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </>,
          document.body
        )}
    </div>
  );
}

export default function SelecaoPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#120f0e] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#cba37b]" />
        </div>
      }
    >
      <SelecaoContent />
    </Suspense>
  );
}
