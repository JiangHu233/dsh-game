// @ts-nocheck
// 切刻自旧 client.js：移植保真优先，暂缓 strict 类型（新写模块不受此豁免）。
/** BuildBar / WireColumn（V7.1 L2025-2113 原样移植）。 */
import React from 'react';
const h = React.createElement;
import { styles } from '../styles/styles';
import { REGISTRY, WIRE_KINDS, typesOfCategory, searchTypes } from '../game/registry-glue';
import { tr } from '../i18n/dict';
    /* ---------- build menu (pop-up panel, ONI-style) ---------- */

    function BuildBar(props) {
      const [open, setOpen] = React.useState(false);
      const [openCategory, setOpenCategory] = React.useState('session');
      const [query, setQuery] = React.useState('');
      const searching = searchTypes(query);
      const list = searching || typesOfCategory(openCategory);
      const openCat = REGISTRY.categories.find(function (c) { return c.id === openCategory; });
      return h('div', { style: styles.buildBar },
        open ? h('div', { style: styles.buildPanel },
          h('div', { style: styles.buildPanelHead },
            h('span', { style: styles.buildPanelTitle },
              searching ? '搜索：' + query : (openCat ? openCat.icon + ' ' + tr('cat.' + openCat.id, openCat.label) : '')),
            h('input', {
              style: styles.buildSearch,
              placeholder: '搜索全部建筑…',
              value: query,
              onChange: function (event) { setQuery(event.target.value); },
            }),
            h('button', {
              style: styles.buildClose,
              onClick: function () { setOpen(false); setQuery(''); },
              title: '关闭',
            }, '✕'),
          ),
          h('div', { style: styles.buildGrid },
            list.map(function (typeId) {
              const def = REGISTRY.types[typeId];
              const active = props.placeType === typeId && props.placing;
              return h('button', {
                key: typeId,
                style: active ? [styles.buildCard, styles.buildCardActive] : styles.buildCard,
                onClick: function () { props.onPickType(typeId); },
                title: def.desc || typeId,
              },
                h('div', { style: styles.buildCardIcon }, def.emoji),
                h('div', { style: styles.buildCardLabel }, def.label),
              );
            }),
            list.length === 0 ? h('div', { style: styles.islandHint }, '（无匹配建筑）') : null,
          ),
        ) : null,
        h('div', { style: styles.buildCategories },
          REGISTRY.categories.map(function (cat) {
            const active = open && openCategory === cat.id && !searching;
            return h('button', {
              key: cat.id,
              style: active ? [styles.catBtn, styles.catBtnActive] : styles.catBtn,
              onClick: function () {
                setOpen(function (prev) { return prev && openCategory === cat.id ? false : true; });
                setOpenCategory(cat.id);
                setQuery('');
              },
              title: cat.label,
            }, cat.icon);
          }),
          props.placing ? h('button', {
            style: [styles.typeBtn, {
              color: 'var(--dsw-alias-state-error-primary)',
              borderColor: 'var(--dsw-alias-state-error-primary)',
            }],
            onClick: function () { props.onExitPlacing && props.onExitPlacing(); },
            title: '退出建造（ESC / 右键）',
          }, '✕ 退出建造') : null,
        ),
      );
    }

    /* ---------- right-edge wire tool column (ONI-style stacked tools) ---------- */

    function WireColumn(props) {
      return h('div', { style: styles.wireColumn },
        h('div', { style: styles.wireColumnTitle }, '🔗 管线'),
        Object.keys(WIRE_KINDS).map(function (kind) {
          const active = props.connectKind === kind;
          const def = WIRE_KINDS[kind];
          return h('button', {
            key: kind,
            style: active ? [styles.wireBtn, styles.wireBtnActive] : styles.wireBtn,
            onClick: function () { props.onPickWire(kind); },
            title: '连线：' + def.label,
          },
            h('span', { style: { color: def.color, marginRight: 6 } }, '▬'),
            h('span', null, def.label),
          );
        }),
      );
    }
export { BuildBar, WireColumn };

