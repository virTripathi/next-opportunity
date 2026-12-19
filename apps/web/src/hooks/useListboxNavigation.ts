import { useCallback, useEffect, useId, useState } from 'react';

export interface UseListboxNavigationOptions {
  isOpen: boolean;
  itemCount: number;
  onOpen: () => void;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
}

/**
 * Shared ARIA combobox/listbox keyboard navigation state for searchable dropdown pickers.
 */
export function useListboxNavigation({
  isOpen,
  itemCount,
  onOpen,
  onClose,
  onSelectIndex,
}: UseListboxNavigationOptions) {
  const listboxId = useId();
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  useEffect(() => {
    if (!isOpen || itemCount <= 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((prev) => (prev >= itemCount ? itemCount - 1 : prev));
  }, [isOpen, itemCount]);

  const getOptionId = useCallback((index: number) => `${listboxId}-option-${index}`, [listboxId]);

  const activeDescendantId =
    isOpen && activeIndex >= 0 && activeIndex < itemCount ? getOptionId(activeIndex) : undefined;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) {
          onOpen();
          setActiveIndex(itemCount > 0 ? 0 : -1);
          return;
        }
        if (itemCount > 0) {
          setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % itemCount));
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) {
          onOpen();
          setActiveIndex(itemCount > 0 ? itemCount - 1 : -1);
          return;
        }
        if (itemCount > 0) {
          setActiveIndex((prev) => (prev <= 0 ? itemCount - 1 : prev - 1));
        }
      } else if (e.key === 'Home' && isOpen && itemCount > 0) {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End' && isOpen && itemCount > 0) {
        e.preventDefault();
        setActiveIndex(itemCount - 1);
      } else if (e.key === 'Enter' && isOpen && activeIndex >= 0 && activeIndex < itemCount) {
        e.preventDefault();
        onSelectIndex(activeIndex);
        setActiveIndex(-1);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        setActiveIndex(-1);
      } else if (e.key === 'Tab' && isOpen) {
        onClose();
        setActiveIndex(-1);
      }
    },
    [activeIndex, isOpen, itemCount, onClose, onOpen, onSelectIndex],
  );

  return {
    activeIndex,
    setActiveIndex,
    listboxId,
    getOptionId,
    activeDescendantId,
    handleKeyDown,
  };
}
