import {Deck, FlyToInterpolator, WebMercatorViewport, LightingEffect, AmbientLight, DirectionalLight} from '@deck.gl/core';
import {GeoJsonLayer, BitmapLayer, TextLayer, ScatterplotLayer, LineLayer} from '@deck.gl/layers';
import {TileLayer} from '@deck.gl/geo-layers';
import {CollisionFilterExtension} from '@deck.gl/extensions';
// the page's scripting API: new deck.DeckGL({container, ...}) like the official standalone bundle
class DeckGL extends Deck {
  constructor({container, ...props}) {
    super({...props, parent: typeof container === 'string' ? document.getElementById(container) : container});
  }
}
globalThis.deck = {DeckGL, FlyToInterpolator, WebMercatorViewport, LightingEffect, AmbientLight, DirectionalLight, GeoJsonLayer, BitmapLayer, TextLayer, ScatterplotLayer, LineLayer, TileLayer, CollisionFilterExtension};
