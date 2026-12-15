import React, { useEffect, useId, useState } from 'react';

export interface CompanySuggestion {
  name: string;
  domain: string;
  logo?: string;
}

interface DomainSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called when a suggestion is chosen with the mouse or the keyboard. */
  onPick: (domain: string) => void;
  suggestions: CompanySuggestion[];
  isLoading: boolean;
  isDark: boolean;
  /** Extra class for the wrapper, which is what the surrounding form lays out. */
  className?: string;
}

// The company/domain box with its suggestions in a menu that floats under it.
// The menu sits on top of the page rather than in it, so suggestions arriving,
// changing or going away never move anything else.
function DomainSearchInput({ value, onChange, onPick, suggestions, isLoading, isDark, className }: DomainSearchInputProps) {
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // A new set of suggestions starts with nothing highlighted.
  useEffect(() => {
    setActiveIndex(-1);
  }, [suggestions]);

  const showMenu = isOpen && (suggestions.length > 0 || isLoading);

  const pick = (domain: string) => {
    setIsOpen(false);
    onPick(domain);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setIsOpen(false);
      return;
    }
    if (suggestions.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      const stepBy = event.key === 'ArrowDown' ? 1 : -1;
      // Wraps through "nothing highlighted" (-1), so Enter can still search what was typed.
      setActiveIndex((index) => ((index + 1 + stepBy + suggestions.length + 1) % (suggestions.length + 1)) - 1);
    } else if (event.key === 'Enter') {
      if (showMenu && activeIndex >= 0) {
        event.preventDefault(); // pick the highlighted company instead of submitting the text
        pick(suggestions[activeIndex].domain);
      } else {
        setIsOpen(false); // the form submits
      }
    }
  };

  return (
    <div className={`truffle-suggest ${className || ''}`}>
      <input
        aria-label='Company or domain'
        className='truffle-suggest__input'
        value={value}
        onChange={(event) => {
          setIsOpen(true);
          onChange(event.currentTarget.value);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        onKeyDown={onKeyDown}
        placeholder='Name or Domain'
        autoComplete='off'
        role='combobox'
        aria-autocomplete='list'
        aria-expanded={showMenu}
        aria-controls={listId}
        aria-activedescendant={showMenu && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
      />
      {
        showMenu ?
          <ul
            id={listId}
            className='truffle-suggest__menu'
            role='listbox'
            aria-label='Matching companies'
            style={{ backgroundColor: isDark ? 'black' : 'white' }}
            // Keep focus in the input so a click lands before the menu closes.
            onMouseDown={(event) => event.preventDefault()}
          >
            {
              suggestions.length === 0 ?
                <li className='truffle-suggest__status' role='presentation'>Finding companies...</li> : <></>
            }
            {suggestions.map((company, index) => (
              <li
                key={company.domain}
                id={`${listId}-${index}`}
                role='option'
                aria-selected={index === activeIndex}
                className={index === activeIndex ? 'truffle-suggest__option truffle-suggest__option--active' : 'truffle-suggest__option'}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => pick(company.domain)}
              >
                <span className='truffle-suggest__name'>{company.name}</span>
                <span className='truffle-suggest__domain'>{company.domain}</span>
              </li>
            ))}
          </ul> : <></>
      }
    </div>
  );
}

export default DomainSearchInput;
