'use client';

import { useState, useCallback, useMemo } from 'react';
import { ProductCardData } from '@/themes/contract';
import { useOptionalStorefront } from './StorefrontProvider';
import { formatWhatsAppDisplay } from './contactLinks';

export interface AdvisorMessage {
  id: string;
  sender: 'ai' | 'user';
  text: string;
  recommendedProducts?: ProductCardData[];
  quickPills?: string[];
  escalateToHuman?: boolean;
  time: string;
}

export interface UseAdvisorChatOptions {
  initialMessages?: AdvisorMessage[];
  apiEndpoint?: string;
  fallbackSupportPhone?: string;
  storeName?: string;
}

export function useAdvisorChat(options?: UseAdvisorChatOptions) {
  const sf = useOptionalStorefront();
  const apiEndpoint = options?.apiEndpoint || '/api/ai/chat';
  const storeName = options?.storeName || sf?.tenant?.name || 'مفتاح الجمال';
  const fallbackSupportDisplay = formatWhatsAppDisplay(
    options?.fallbackSupportPhone || sf?.tenant?.contact?.whatsapp || sf?.tenant?.whatsapp
  );

  const defaultInitialMessages = useMemo<AdvisorMessage[]>(
    () => [
      {
        id: 'welcome-1',
        sender: 'ai',
        text: `أهلاً بكِ في ${storeName}. أنا مستشاركِ الذكي لفحص الأصالة واقتراح الاختيار المثالي. كيف يمكنني مساعدتكِ اليوم؟`,
        quickPills: ['فحص سيروم فيتامين سي', 'روتين البشرة الدهنية', 'خدمة التوصيل بصنعاء'],
        time: 'الآن',
      },
    ],
    [storeName]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<AdvisorMessage[]>(
    options?.initialMessages || defaultInitialMessages
  );
  const [inputVal, setInputVal] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [suggestedProducts, setSuggestedProducts] = useState<ProductCardData[]>([]);
  const [handoff, setHandoff] = useState(false);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((prev) => !prev), []);

  const sendMessage = useCallback(
    async (textToSend?: string) => {
      const text = (textToSend !== undefined ? textToSend : inputVal).trim();
      if (!text || isTyping) return;

      const userMsg: AdvisorMessage = {
        id: Date.now().toString(),
        sender: 'user',
        text,
        time: 'الآن',
      };

      setMessages((prev) => [...prev, userMsg]);
      setInputVal('');
      setIsTyping(true);

      try {
        const res = await fetch(apiEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
        });
        const data = await res.json();

        const recommended = data.recommendedProducts || [];
        const aiMsg: AdvisorMessage = {
          id: (Date.now() + 1).toString(),
          sender: 'ai',
          text: data.text || `يسعدنا استشارتك. فريق ${storeName} مستعد لخدمتك.`,
          recommendedProducts: recommended,
          quickPills: data.quickPills || [],
          escalateToHuman: Boolean(data.escalateToHuman),
          time: 'الآن',
        };

        setMessages((prev) => [...prev, aiMsg]);
        setSuggestedProducts(recommended);
        if (data.escalateToHuman) {
          setHandoff(true);
        }
      } catch {
        const fallbackMsg: AdvisorMessage = {
          id: (Date.now() + 1).toString(),
          sender: 'ai',
          text: `يسعدنا تواصلك معنا مباشرة عبر واتساب ${storeName}: ${fallbackSupportDisplay}`,
          escalateToHuman: true,
          time: 'الآن',
        };
        setMessages((prev) => [...prev, fallbackMsg]);
        setHandoff(true);
      } finally {
        setIsTyping(false);
      }
    },
    [inputVal, isTyping, apiEndpoint, storeName, fallbackSupportDisplay]
  );

  return {
    isOpen,
    setIsOpen,
    open,
    close,
    toggle,
    messages,
    inputVal,
    setInputVal,
    isTyping,
    suggestedProducts,
    handoff,
    sendMessage,
  };
}
