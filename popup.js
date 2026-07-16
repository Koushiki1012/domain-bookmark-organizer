document.addEventListener('DOMContentLoaded', () => {
  const $ = id => document.getElementById(id);
  const dom = Object.fromEntries(['customSelect', 'customSelectTrigger', 'customSelectText', 'customSelectOptions', 'bookmarkList', 'addBookmarkBtn', 'searchInput', 'confirmOverlay', 'confirmMsg', 'confirmYes', 'confirmNo', 'toast', 'darkModeBtn', 'lightModeBtn'].map(id => [id, $(id)]));

  let groupedBookmarks = {}, allDomainsSorted = [], pendingRemove = null, currentDropdownValue = '';

  const getDomain = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const getFaviconUrl = pageUrl => {
    const url = new URL(chrome.runtime.getURL('/_favicon/'));
    url.searchParams.set('pageUrl', pageUrl);
    url.searchParams.set('size', '32');
    return url.toString();
  };

  const toggleTheme = isDark => {
    document.body.classList.toggle('dark', isDark);
    localStorage.setItem('darkMode', isDark);
    dom.darkModeBtn.style.display = isDark ? 'none' : 'inline-block';
    dom.lightModeBtn.style.display = isDark ? 'inline-block' : 'none';
  };
  toggleTheme(localStorage.getItem('darkMode') === 'true');
  dom.darkModeBtn.onclick = () => toggleTheme(true);
  dom.lightModeBtn.onclick = () => toggleTheme(false);

  dom.customSelectTrigger.onclick = e => {
    e.stopPropagation();
    dom.customSelect.classList.toggle('open');
    dom.customSelectOptions.classList.toggle('hidden');
  };
  document.onclick = e => {
    if (!dom.customSelect.contains(e.target)) {
      dom.customSelect.classList.remove('open');
      dom.customSelectOptions.classList.add('hidden');
    }
  };

  const setDropdownValue = (domain, skipRender = false) => {
    currentDropdownValue = domain;
    if (!domain) {
      dom.customSelectText.textContent = '-- Choose a Website --';
      if (!skipRender) dom.bookmarkList.innerHTML = '';
      return;
    }
    dom.customSelectText.textContent = `${domain} (${groupedBookmarks[domain]?.length || 0})`;
    if (!skipRender && !dom.searchInput.value.trim()) renderBookmarks(domain);
  };

  const showToast = (msg, duration = 2000) => {
    dom.toast.textContent = msg;
    dom.toast.classList.remove('hidden');
    void dom.toast.offsetWidth;
    dom.toast.classList.add('show');
    setTimeout(() => {
      dom.toast.classList.remove('show');
      setTimeout(() => dom.toast.classList.add('hidden'), 300);
    }, duration);
  };

  const hideConfirm = () => { dom.confirmOverlay.classList.add('hidden'); pendingRemove = null; };
  dom.confirmNo.onclick = hideConfirm;

  dom.confirmYes.onclick = () => {
    if (!pendingRemove) return;
    const { id, domain, li } = pendingRemove;
    hideConfirm();
    li.classList.add('removing');
    li.addEventListener('animationend', () => {
      chrome.bookmarks.remove(id, () => {
        if (chrome.runtime.lastError) return showToast(' Could not remove bookmark');
        groupedBookmarks[domain] = groupedBookmarks[domain].filter(b => b.id !== id);
        if (!groupedBookmarks[domain].length) {
          delete groupedBookmarks[domain];
          allDomainsSorted = allDomainsSorted.filter(d => d !== domain);
        }
        populateDropdown(allDomainsSorted);
        setDropdownValue(groupedBookmarks[domain] ? domain : '');
        showToast(' Bookmark removed');
      });
    }, { once: true });
  };

  const traverseBookmarks = nodes => nodes.forEach(node => {
    if (node.url) {
      const domain = getDomain(node.url);
      if (domain) (groupedBookmarks[domain] ??= []).push({ id: node.id, title: node.title || node.url, url: node.url });
    }
    if (node.children) traverseBookmarks(node.children);
  });

  const el = (tag, props, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'style' && typeof v === 'string') e.style.cssText = v;
      else e[k] = v;
    }
    e.append(...children);
    return e;
  };

  const populateDropdown = domains => {
    dom.customSelectOptions.innerHTML = '';
    domains.forEach(domain => {
      const li = el('li', {
        className: `custom-select-option ${domain === currentDropdownValue ? 'selected' : ''}`,
        textContent: `${domain} (${groupedBookmarks[domain]?.length || 0})`,
        onclick: e => {
          e.stopPropagation();
          setDropdownValue(domain);
          dom.customSelect.classList.remove('open');
          dom.customSelectOptions.classList.add('hidden');
          Array.from(dom.customSelectOptions.children).forEach(c => c.classList.remove('selected'));
          li.classList.add('selected');
        }
      });
      dom.customSelectOptions.append(li);
    });
  };

  const createBookmarkLi = (bookmark, domain, index) => {
    const favicon = el('img', { className: 'favicon', src: getFaviconUrl(bookmark.url), alt: '', onerror: function() { this.style.display = 'none'; } });
    const a = el('a', { href: bookmark.url, textContent: bookmark.title, target: '_blank' });
    const removeBtn = el('button', { className: 'remove-btn', textContent: 'Remove', onclick: () => {
      pendingRemove = { id: bookmark.id, domain, li };
      dom.confirmMsg.textContent = `Remove "${bookmark.title.substring(0, 30)}${bookmark.title.length > 30 ? '…' : ''}"?`;
      dom.confirmOverlay.classList.remove('hidden');
    }});
    const li = el('li', { style: `animation-delay: ${index * 0.04}s` }, favicon, a, removeBtn);

    a.ondblclick = e => {
      e.preventDefault();
      const input = el('input', { type: 'text', className: 'bookmark-title-input', value: bookmark.title });
      li.replaceChild(input, a);
      input.focus();
      input.select();
      
      const save = () => {
        const newTitle = input.value.trim() || bookmark.title;
        chrome.bookmarks.update(bookmark.id, { title: newTitle }, () => {
          if (!chrome.runtime.lastError) { bookmark.title = newTitle; showToast('Title updated'); }
          a.textContent = bookmark.title;
          li.replaceChild(a, input);
        });
      };
      input.onblur = save;
      input.onkeydown = ke => {
        if (ke.key === 'Enter') { input.onblur = null; save(); }
        if (ke.key === 'Escape') { input.onblur = null; li.replaceChild(a, input); }
      };
    };
    return li;
  };

  const renderBookmarks = domain => {
    dom.bookmarkList.innerHTML = '';
    if (!domain || !groupedBookmarks[domain]) return;
    dom.bookmarkList.append(el('li', { className: 'domain-header', textContent: `${domain} (${groupedBookmarks[domain].length})`, style: 'animation-delay: 0s' }));
    groupedBookmarks[domain].forEach((b, i) => dom.bookmarkList.append(createBookmarkLi(b, domain, i + 1)));
  };

  const performSearch = query => {
    const q = query.toLowerCase().trim();
    dom.bookmarkList.innerHTML = '';
    if (!q) return setDropdownValue('', true) || populateDropdown(allDomainsSorted);
    
    const matched = allDomainsSorted.filter(d => 
      d.toLowerCase().includes(q) || groupedBookmarks[d].some(b => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q))
    ).sort();
    
    populateDropdown(matched);
    if (!matched.length) {
      dom.bookmarkList.append(el('li', { className: 'no-results', textContent: `No bookmarks found for "${query}"` }));
      return setDropdownValue('', true);
    }
    if (matched.length === 1) setDropdownValue(matched[0], true);

    let idx = 0;
    matched.forEach(domain => {
      const filtered = domain.toLowerCase().includes(q) ? groupedBookmarks[domain] : groupedBookmarks[domain].filter(b => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
      if (!filtered.length) return;
      dom.bookmarkList.append(el('li', { className: 'domain-header', textContent: `${domain} (${filtered.length})`, style: `animation-delay: ${idx++ * 0.04}s` }));
      filtered.forEach(b => dom.bookmarkList.append(createBookmarkLi(b, domain, idx++)));
    });
  };

  dom.searchInput.oninput = () => performSearch(dom.searchInput.value);

  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0];
    const currentDomain = tab?.url ? getDomain(tab.url) : '';

    chrome.bookmarks.getTree(tree => {
      traverseBookmarks(tree);
      allDomainsSorted = Object.keys(groupedBookmarks).sort();
      populateDropdown(allDomainsSorted);
      if (currentDomain && groupedBookmarks[currentDomain]) setDropdownValue(currentDomain);
    });

    dom.addBookmarkBtn.onclick = () => {
      if (!tab?.url) return showToast(' Chrome blocked URL access');
      chrome.bookmarks.create({ title: tab.title || tab.url, url: tab.url }, b => {
        if (chrome.runtime.lastError) return showToast(' Could not save bookmark');
        const domain = getDomain(b.url);
        if (!groupedBookmarks[domain]) allDomainsSorted = [...allDomainsSorted, domain].sort();
        (groupedBookmarks[domain] ??= []).push({ id: b.id, title: b.title || b.url, url: b.url });
        populateDropdown(allDomainsSorted);
        setDropdownValue(domain);
        showToast('✔ Bookmarked!');
      });
    };
  });
});
